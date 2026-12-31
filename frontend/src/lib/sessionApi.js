/** Authenticated chat session client. The caller owns the current scope. */
import { api } from "./api";

const path = id => "/ai/sessions/" + encodeURIComponent(id);
const scoped = (scope, signal) => ({ expectedAuthScope: scope, signal });
export const sessionApi = {
  list: (search = "", scope, signal) =>
    api.get("/ai/sessions", { ...scoped(scope, signal), params: search ? { search } : {} }).then(r => r.data),
  get: (id, scope, signal) =>
    api.get(path(id), scoped(scope, signal)).then(r => r.data),
  create: (data = {}, scope, signal) =>
    api.post("/ai/sessions", { title: "New Chat", ...data }, scoped(scope, signal)).then(r => r.data),
  update: (id, patch, scope, signal) =>
    api.patch(path(id), patch, scoped(scope, signal)).then(r => r.data),
  delete: (id, scope, signal) =>
    api.delete(path(id), scoped(scope, signal)).then(r => r.data),
  duplicate: (id, scope, signal) =>
    api.post(path(id) + "/duplicate", {}, scoped(scope, signal)).then(r => r.data),
  autoTitle: (id, scope, signal) =>
    api.post(path(id) + "/auto-title", {}, scoped(scope, signal)).then(r => r.data),
};
