import { Router, type Response } from "express";
import { z } from "zod";
import Redis from "ioredis";
import { authMiddleware, type AuthRequest } from "../../../shared/auth";
import { prisma } from "../../../shared/prisma";
import {
  loadAuthorization,
  requirePermission,
} from "../../modules/rbac/permission.middleware";

const router = Router();
const redis = new Redis({
  host: process.env.REDIS_HOST ?? "127.0.0.1",
  port: Number(process.env.REDIS_PORT ?? 6379),
  lazyConnect: true,
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
  connectTimeout: 5000,
});
redis.on("error", () => {});
const numeric = z.string().regex(/^\d{1,30}$/);
const button = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("QUICK_REPLY"),
    text: z.string().trim().min(1).max(25),
  }),
  z.object({
    type: z.literal("URL"),
    text: z.string().trim().min(1).max(25),
    url: z
      .string()
      .url()
      .max(2000)
      .refine((v) => /^https:\/\//i.test(v) && !v.includes("{{")),
  }),
  z.object({
    type: z.literal("PHONE_NUMBER"),
    text: z.string().trim().min(1).max(25),
    phone_number: z.string().regex(/^\+[1-9]\d{6,14}$/),
  }),
]);
const content = z
  .object({
    category: z.enum(["MARKETING", "UTILITY"]),
    header: z.string().trim().max(60).default(""),
    body: z.string().trim().min(1).max(1024),
    footer: z.string().trim().max(60).default(""),
    examples: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
    buttons: z.array(button).max(3).default([]),
  })
  .superRefine((v, ctx) => {
    const nums = [...v.body.matchAll(/\{\{([1-9]\d*)\}\}/g)].map((m) =>
      Number(m[1]),
    );
    const unique = [...new Set(nums)].sort((a, b) => a - b);
    if (
      unique.some((n, i) => n !== i + 1) ||
      unique.length !== v.examples.length ||
      /[{}]/.test(v.body.replace(/\{\{[1-9]\d*\}\}/g, "")) ||
      /[{}]/.test(v.header + v.footer)
    )
      ctx.addIssue({
        code: "custom",
        message:
          "Use sequential body variables {{1}}, {{2}} with one sample each; header/footer must be static.",
      });
    if (
      v.buttons.filter((b) => b.type === "PHONE_NUMBER").length > 1 ||
      v.buttons.filter((b) => b.type === "URL").length > 2
    )
      ctx.addIssue({
        code: "custom",
        message: "Maximum one phone button and two URL buttons.",
      });
  });
const identity = z.object({
  name: z.string().regex(/^[a-z0-9_]{1,512}$/),
  language: z.string().regex(/^[a-z]{2,3}(?:_[A-Z]{2})?$/),
});
class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
async function budget(waba: string, write: boolean) {
  try {
    if (redis.status === "wait") await redis.connect();
    if (redis.status !== "ready") throw new Error("Redis unavailable");
    const key = `bevatel:wa-template:${waba}:${write ? "write" : "read"}`;
    const n = Number(
      await redis.eval(
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",
        1,
        key,
      ),
    );
    if (n > (write ? 5 : 30))
      throw new HttpError(
        429,
        "Template request limit reached. Try again in one minute.",
      );
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(
      503,
      "Template rate limiter unavailable. Try again later.",
    );
  }
}
async function account(req: AuthRequest) {
  const a = await prisma.channelAccount.findFirst({
    where: {
      id: String(req.params.accountId),
      organizationId: req.user!.organizationId,
      channel: "WHATSAPP",
      status: "ACTIVE",
    },
    select: { externalAccountId: true, accessToken: true },
  });
  if (!a) throw new HttpError(404, "WhatsApp account not found");
  if (
    !a.externalAccountId ||
    !numeric.safeParse(a.externalAccountId).success ||
    !a.accessToken
  )
    throw new HttpError(422, "Configure WABA ID and access token first");
  return { waba: a.externalAccountId, token: a.accessToken };
}
type Account = Awaited<ReturnType<typeof account>>;
async function graph(
  a: Account,
  path: string,
  method = "GET",
  query: Record<string, string> = {},
  body?: unknown,
) {
  await budget(a.waba, method !== "GET");
  const version = process.env.META_GRAPH_VERSION ?? "v26.0";
  if (!/^v\d+\.\d+$/.test(version))
    throw new HttpError(503, "Invalid Graph API version");
  const url = new URL(`https://graph.facebook.com/${version}/${path}`);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  let res: Awaited<ReturnType<typeof fetch>>;
  try {
    res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${a.token}`,
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
      redirect: "error",
    });
  } catch {
    throw new HttpError(
      502,
      "Meta request failed or timed out. Refresh before retrying a write.",
    );
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.error) {
    const code = Number(data?.error?.code);
    const limited =
      res.status === 429 || [4, 17, 32, 613, 80007].includes(code);
    throw new HttpError(
      limited ? 429 : 422,
      `Meta rejected the request${Number.isFinite(code) ? ` (code ${code})` : ""}. ${String(
        data?.error?.error_user_msg ??
          data?.error?.message ??
          "Check account permissions and template rules.",
      )
        .split(a.token)
        .join("[redacted]")
        .slice(0, 500)}`,
    );
  }
  return data;
}
const fields = "id,name,language,category,status,components,parameter_format";
async function owned(a: Account, id: string, name: string) {
  let after = "";
  for (let i = 0; i < 5; i++) {
    const data = await graph(a, `${a.waba}/message_templates`, "GET", {
      fields,
      name,
      limit: "100",
      ...(after ? { after } : {}),
    });
    const found = (data.data ?? []).find(
      (t: { id: string; name: string }) => t.id === id && t.name === name,
    );
    if (found) return found;
    after = data.paging?.next ? data.paging?.cursors?.after : "";
    if (!after) break;
  }
  throw new HttpError(404, "Template not found in this WABA");
}
export async function validateContactTemplate(
  a: { externalAccountId: string | null; accessToken: string | null },
  id: string,
  name: string,
  language: string,
  supplied: unknown[],
) {
  if (
    !a.externalAccountId ||
    !numeric.safeParse(a.externalAccountId).success ||
    !a.accessToken
  )
    throw new HttpError(422, "Configure WABA ID and access token first");
  const t = await owned(
    { waba: a.externalAccountId, token: a.accessToken },
    id,
    name,
  );
  if (
    t.status !== "APPROVED" ||
    t.language !== language ||
    !Array.isArray(t.components)
  )
    throw new HttpError(
      422,
      "Template is no longer approved for this account and language. Refresh templates.",
    );
  const expected = new Map<
    string,
    { kind: string; names?: string[]; count: number }
  >();
  const fail = () => {
    throw new HttpError(
      422,
      "Template parameters do not match the approved template. Refresh and fill all required fields.",
    );
  };
  for (const c of t.components) {
    const type = String(c.type).toLowerCase();
    if (type === "header" && c.format !== "TEXT") {
      const kind = String(c.format).toLowerCase();
      if (!["image", "video", "document"].includes(kind)) fail();
      expected.set(type, { kind, count: 1 });
      continue;
    }
    if (type === "buttons") {
      for (const [i, b] of (c.buttons ?? []).entries()) {
        if (b.type === "URL") {
          const url = String(b.url ?? "");
          if (/\{\{/.test(url)) {
            if (
              !/\{\{\s*1\s*\}\}$/.test(url) ||
              (url.match(/\{\{/g) ?? []).length !== 1
            )
              fail();
            expected.set(`button:${i}`, { kind: "text", count: 1 });
          }
        } else if (!["QUICK_REPLY", "PHONE_NUMBER"].includes(b.type)) fail();
      }
      continue;
    }
    if (!["header", "body", "footer"].includes(type)) fail();
    const text = String(c.text ?? "");
    const re = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
    const tokens = [...new Set([...text.matchAll(re)].map((m) => m[1]))];
    if (
      /\{\{/.test(text.replace(re, "")) ||
      (type === "footer" && tokens.length)
    )
      fail();
    if (!tokens.length) continue;
    if (t.parameter_format === "NAMED") {
      if (tokens.some((k) => !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(k))) fail();
      expected.set(type, { kind: "text", names: tokens, count: tokens.length });
    } else {
      tokens.sort((x, y) => Number(x) - Number(y));
      if (tokens.some((k, i) => k !== String(i + 1))) fail();
      expected.set(type, { kind: "text", count: tokens.length });
    }
  }
  const schema = z.object({
    type: z.string(),
    index: z.string().optional(),
    sub_type: z.string().optional(),
    parameters: z.array(
      z.object({
        type: z.string(),
        text: z.string().optional(),
        parameter_name: z.string().optional(),
        image: z.object({ link: z.string() }).optional(),
        video: z.object({ link: z.string() }).optional(),
        document: z.object({ link: z.string() }).optional(),
      }),
    ),
  });
  for (const raw of supplied) {
    const parsed = schema.safeParse(raw);
    if (!parsed.success) throw new HttpError(422, "Invalid template component");
    const c = parsed.data;
    const key = c.type === "button" ? `button:${c.index}` : c.type;
    const e = expected.get(key);
    if (
      !e ||
      c.parameters.length !== e.count ||
      (c.type === "button" && c.sub_type !== "url")
    )
      throw new HttpError(
        422,
        "Unexpected template component or parameter count",
      );
    const names = new Set<string>();
    for (const p of c.parameters) {
      if (p.type !== e.kind) fail();
      if (e.kind === "text") {
        if (!p.text?.trim() || p.text.length > 1024) fail();
        if (e.names) {
          if (
            !p.parameter_name ||
            !e.names.includes(p.parameter_name) ||
            names.has(p.parameter_name)
          )
            fail();
          else names.add(p.parameter_name);
        } else if (p.parameter_name !== undefined) fail();
      } else {
        const media =
          e.kind === "image"
            ? p.image
            : e.kind === "video"
              ? p.video
              : p.document;
        if (
          !media ||
          !/^https:\/\//i.test(media.link) ||
          media.link.length > 2048
        )
          fail();
      }
    }
    expected.delete(key);
  }
  if (expected.size) fail();
}

function components(v: z.infer<typeof content>) {
  return [
    ...(v.header ? [{ type: "HEADER", format: "TEXT", text: v.header }] : []),
    {
      type: "BODY",
      text: v.body,
      ...(v.examples.length ? { example: { body_text: [v.examples] } } : {}),
    },
    ...(v.footer ? [{ type: "FOOTER", text: v.footer }] : []),
    ...(v.buttons.length ? [{ type: "BUTTONS", buttons: v.buttons }] : []),
  ];
}
function handle(res: Response, e: unknown) {
  if (e instanceof HttpError) {
    if (e.status === 429) res.set("Retry-After", "60");
    return res.status(e.status).json({ success: false, message: e.message });
  }
  if (e instanceof z.ZodError)
    return res.status(422).json({
      success: false,
      message: e.issues.map((i) => i.message).join("; "),
    });
  return res
    .status(500)
    .json({ success: false, message: "Unable to manage templates" });
}
router.use(authMiddleware, loadAuthorization);
router.get(
  "/accounts",
  requirePermission("whatsapp.templates.view"),
  async (req: AuthRequest, res) => {
    try {
      const data = await prisma.channelAccount.findMany({
        where: {
          organizationId: req.user!.organizationId,
          channel: "WHATSAPP",
          status: "ACTIVE",
        },
        select: {
          id: true,
          name: true,
          externalAccountId: true,
          phoneNumberId: true,
        },
      });
      res.json({
        success: true,
        data,
        canManage: res.locals.authorization.permissions.includes(
          "whatsapp.templates.manage",
        ),
      });
    } catch (e) {
      handle(res, e);
    }
  },
);
const listTemplates = async (req: AuthRequest, res: Response) => {
  try {
    const a = await account(req);
    const q = z
      .object({
        after: z.string().max(2048).optional(),
        name: z.string().max(512).optional(),
      })
      .parse(req.query);
    const data = await graph(a, `${a.waba}/message_templates`, "GET", {
      fields,
      limit: "20",
      ...(q.after ? { after: q.after } : {}),
      ...(q.name ? { name: q.name } : {}),
    });
    res.json({
      success: true,
      data: req.path.startsWith("/send-accounts/")
        ? (data.data ?? []).filter(
            (t: { status: string }) => t.status === "APPROVED",
          )
        : (data.data ?? []),
      after: data.paging?.next ? (data.paging?.cursors?.after ?? null) : null,
    });
  } catch (e) {
    handle(res, e);
  }
};
router.get(
  "/accounts/:accountId",
  requirePermission("whatsapp.templates.view"),
  listTemplates,
);
router.get(
  "/send-accounts/:accountId",
  requirePermission("conversations.reply"),
  listTemplates,
);
router.post(
  "/accounts/:accountId",
  requirePermission("whatsapp.templates.manage"),
  async (req: AuthRequest, res) => {
    try {
      const a = await account(req);
      const v = content.parse(req.body);
      const i = identity.parse(req.body);
      const data = await graph(
        a,
        `${a.waba}/message_templates`,
        "POST",
        {},
        { ...i, category: v.category, components: components(v) },
      );
      res.status(201).json({ success: true, data });
    } catch (e) {
      handle(res, e);
    }
  },
);
router.patch(
  "/accounts/:accountId/:templateId",
  requirePermission("whatsapp.templates.manage"),
  async (req: AuthRequest, res) => {
    try {
      const a = await account(req);
      const id = numeric.parse(req.params.templateId);
      const v = content.parse(req.body);
      const { name } = identity.parse(req.body);
      const t = await owned(a, id, name);
      if (
        !["APPROVED", "REJECTED", "PAUSED"].includes(t.status) ||
        !["MARKETING", "UTILITY"].includes(t.category) ||
        t.parameter_format === "NAMED" ||
        !t.components?.every(
          (c: any) =>
            ["BODY", "FOOTER"].includes(c.type) ||
            (c.type === "HEADER" &&
              c.format === "TEXT" &&
              !c.text?.includes("{{")) ||
            (c.type === "BUTTONS" &&
              c.buttons?.every(
                (b: any) =>
                  ["QUICK_REPLY", "URL", "PHONE_NUMBER"].includes(b.type) &&
                  !b.url?.includes("{{"),
              )),
        )
      )
        throw new HttpError(
          422,
          "This template requires editing in Meta Manager or is not currently editable.",
        );
      const data = await graph(
        a,
        id,
        "POST",
        {},
        { category: v.category, components: components(v) },
      );
      res.json({ success: true, data });
    } catch (e) {
      handle(res, e);
    }
  },
);
router.delete(
  "/accounts/:accountId/:templateId",
  requirePermission("whatsapp.templates.manage"),
  async (req: AuthRequest, res) => {
    try {
      const a = await account(req);
      const id = numeric.parse(req.params.templateId);
      const name = z
        .string()
        .regex(/^[a-z0-9_]{1,512}$/)
        .parse(req.query.name);
      await owned(a, id, name);
      const data = await graph(a, `${a.waba}/message_templates`, "DELETE", {
        hsm_id: id,
        name,
      });
      res.json({ success: true, data });
    } catch (e) {
      handle(res, e);
    }
  },
);
export default router;
