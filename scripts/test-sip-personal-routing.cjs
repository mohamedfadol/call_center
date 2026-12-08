const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const routes = new Map();
const router = { use() {} };
for (const method of ["get", "post", "patch", "delete"])
  router[method] = (path, ...handlers) =>
    routes.set(method + " " + path, handlers);
const auth = {
  loadAuthorization: (_q, _s, n) => n(),
  requirePermission: (key) => (_q, s, n) =>
    s.locals.authorization.permissions.includes(key)
      ? n()
      : s.status(403).json({ success: false }),
};
const exportsObj = {};
const source = fs.readFileSync(
  "src/modules/sip/routes/sip-agent.routes.ts",
  "utf8",
);
vm.runInNewContext(
  ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText,
  {
    exports: exportsObj,
    require(name) {
      if (name === "express") return { Router: () => router };
      if (name.includes("permission.middleware")) return auth;
      if (name.includes("sip-agent-crypto"))
        return { decryptSipAgentSecret: () => "fake-test-secret" };
      throw Error(name);
    },
  },
);
const id = "11111111-1111-4111-8111-111111111111";
let query,
  calls = 0;
exportsObj.createSipAgentRoutes({
  sipAgentExtension: {
    findFirst: async (q) => {
      calls++;
      query = q;
      return q.where.sipConnectionId && q.where.sipConnectionId !== id
        ? null
        : {
            extension: "1001",
            authUsername: "1001",
            passwordEncrypted: "fake",
            sipConnection: {
              id,
              name: "Test",
              sipDomain: "example.invalid",
              websocketUrl: "wss://example.invalid",
            },
          };
    },
  },
});
async function request(params, permissions) {
  const req = {
    query: params,
    user: { id: "employee", organizationId: "org-a" },
  };
  const res = {
    locals: { authorization: { permissions } },
    code: 200,
    status(c) {
      this.code = c;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  const handlers = routes.get("get /me");
  let i = 0;
  const next = (e) => {
    if (e) throw e;
    return handlers[i++]?.(req, res, next);
  };
  await next();
  return res;
}
(async () => {
  let r = await request({}, ["sip.view.own"]);
  assert.equal(r.code, 200);
  assert.equal(r.body.data.extension, "1001");
  assert.equal(query.where.userId, "employee");
  assert.equal(query.where.organizationId, "org-a");
  assert.equal(query.where.enabled, true);
  assert.equal(query.where.sipConnection.is.organizationId, "org-a");
  assert.equal(query.where.sipConnectionId, undefined);
  r = await request({ connectionId: id }, ["sip.view.own"]);
  assert.equal(r.code, 200);
  assert.equal(query.where.sipConnectionId, id);
  r = await request({ connectionId: "22222222-2222-4222-8222-222222222222" }, [
    "sip.view.own",
  ]);
  assert.equal(r.code, 403);
  r = await request({ connectionId: "bad" }, ["sip.view.own"]);
  assert.equal(r.code, 400);
  r = await request({}, []);
  assert.equal(r.code, 403);
  assert.equal(calls, 3);
  console.log(
    "PASS: own assignment, legacy query, mismatch, invalid ID, missing permission",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
