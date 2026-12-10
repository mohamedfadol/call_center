import type { Router } from "express";

import prisma from "../../../shared/prisma";

import { createGrandstreamRoutes } from "./grandstream.routes";
import { GrandstreamConnectionManager } from "./grandstream-connection-manager";
import { GrandstreamScopedCallTracker } from "./grandstream-scoped-call-tracker";
import { GrandstreamWebSocket } from "./grandstream.websocket";
import { GrandstreamCallTrackerService } from "./grandstream-call-tracker.service";
import { GrandstreamRecoveryService } from "./grandstream-recovery.service";
import { GrandstreamCdrSyncService } from "./grandstream-cdr-sync.service";

import { routingRedisConnection } from "./grandstream-routing.queue";
import { createRoutingWorkers } from "./grandstream-routing.worker";

const grandstreamTracker = new GrandstreamCallTrackerService();
const grandstreamRecovery = new GrandstreamRecoveryService(grandstreamTracker);
const grandstreamCdrSync = new GrandstreamCdrSyncService();

const scopedEnabled = process.env.GRANDSTREAM_SCOPED_TRACKER_ENABLED === "true";
const scopedTracker = new GrandstreamScopedCallTracker(prisma);
let recoveryTimer: ReturnType<typeof setInterval> | undefined;
let started = false;
function recover(trigger: "STARTUP" | "RECONNECTED" | "INTERVAL"): void {
  void grandstreamRecovery
    .auditUnfinishedCalls(trigger)
    .catch((error) =>
      console.error("[Grandstream Module] Recovery failed", error),
    );
}

const manager = new GrandstreamConnectionManager(
  (context, event) => scopedTracker.handleEvent(context, event),
  30_000,
  () => recover("RECONNECTED"),
);

let hasSubscribedBefore = false;
let recoveryRunning = false;

let routingWorkers: ReturnType<typeof createRoutingWorkers> | null = null;

const grandstreamWebSocket = new GrandstreamWebSocket(
  async (event) => {
    await grandstreamTracker.handleEvent(event);
  },
  async () => {
    const trigger = hasSubscribedBefore ? "RECONNECTED" : "STARTUP";
    hasSubscribedBefore = true;
    if (recoveryRunning) {
      console.log("[Grandstream Module] Recovery already running");
      return;
    }

    recoveryRunning = true;
    try {
      await grandstreamRecovery.auditUnfinishedCalls(trigger);
    } catch (error) {
      console.error("[Grandstream Module] Recovery failed", error);
    } finally {
      recoveryRunning = false;
    }
  },
);

export function createGrandstreamModule(): Router {
  return createGrandstreamRoutes();
}

export function startGrandstreamEvents(): void {
  if (started) return;
  started = true;
  grandstreamCdrSync.start();
  if (
    process.env.GRANDSTREAM_ROUTING_WORKER_ENABLED === "true" &&
    !routingWorkers
  ) {
    routingWorkers = createRoutingWorkers(prisma, routingRedisConnection());
    console.log("[Grandstream Module] Routing workers started");
  }

  if (process.env.GRANDSTREAM_EVENTS_ENABLED !== "true") {
    console.log("[Grandstream WS] Event listener disabled");
    return;
  }

  if (scopedEnabled) {
    console.info("[Grandstream Module] Scoped tracker enabled");
    scopedTracker.start();
    manager.start();
    recover("STARTUP");
    recoveryTimer = setInterval(() => recover("INTERVAL"), 300_000);
    recoveryTimer.unref();
  } else {
    grandstreamWebSocket.start();
  }
}

export function stopGrandstreamEvents(): void {
  started = false;
  if (recoveryTimer) clearInterval(recoveryTimer);
  recoveryTimer = undefined;
  void manager
    .stop()
    .catch((error) => console.error("[PBX Manager] Stop failed", error));
  scopedTracker.stop();
  grandstreamWebSocket.stop();
  grandstreamCdrSync.stop();

  const workers = routingWorkers;
  routingWorkers = null;

  if (workers) {
    void Promise.all([workers.inbound.close(), workers.outbound.close()]).catch(
      (error) => {
        console.error("[Grandstream Module] Worker shutdown failed", error);
      },
    );
  }
}
