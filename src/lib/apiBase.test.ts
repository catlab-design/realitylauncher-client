import { afterEach, describe, expect, it } from "bun:test";
import { BACKUP_API_BASE_URL, PRIMARY_API_BASE_URL, apiUrl, getApiBase, setApiBase } from "./apiBase";

afterEach(() => setApiBase(PRIMARY_API_BASE_URL));

describe("apiUrl", () => {
  it("builds an absolute URL on the Reality API", () => {
    expect(apiUrl("/instances/public")).toBe(`${PRIMARY_API_BASE_URL}/instances/public`);
    expect(new URL(apiUrl("/instances/public")).host).toBe("api.reality.notpumpkins.dev");
  });

  it("adds non-empty query params and skips empty ones", () => {
    expect(apiUrl("/instances/public", { q: "Giant's Clash" })).toBe(`${PRIMARY_API_BASE_URL}/instances/public?q=Giant%27s+Clash`);
    expect(apiUrl("/instances/public", { q: "" })).toBe(`${PRIMARY_API_BASE_URL}/instances/public`);
  });

  it("follows a switch to the backup domain", () => {
    setApiBase(BACKUP_API_BASE_URL);
    expect(new URL(apiUrl("/x")).host).toBe("api.reality.catlabdesign.space");
  });

  it("ignores bases that are not one of the two Reality domains", () => {
    setApiBase("https://evil.example");
    expect(getApiBase()).toBe(PRIMARY_API_BASE_URL);
  });
});
