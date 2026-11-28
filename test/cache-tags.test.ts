import { describe, expect, it } from "vitest";
import { keepsQueryString, notFoundTags, tagsForPath } from "../src/lib/cache-tags";

const url = (path: string) => new URL(path, "https://ruthsmarriage.com");

describe("notFoundTags", () => {
	it("tags unknown multi-segment paths so their 404s can be cached", () => {
		for (const path of ["/2019/05/old-post/", "/wp-content/plugins/x/", "/a/b/c"]) {
			expect(tagsForPath(path)).toEqual([]);
			const tags = notFoundTags(path);
			expect(tags).toContain("all");
			// Any publish purges it.
			for (const c of ["posts", "services", "resources"]) expect(tags).toContain(c);
		}
	});

	it("never tags the admin, its API or the login page", () => {
		for (const path of ["/_emdash/admin", "/_emdash/api/x", "/admin/", "/login"]) {
			expect(notFoundTags(path)).toEqual([]);
		}
	});
});

describe("keepsQueryString", () => {
	it("drops tracking tags on the home page and pagination", () => {
		expect(keepsQueryString(url("/?utm_source=x"))).toBe(false);
		expect(keepsQueryString(url("/?fbclid=1"))).toBe(false);
		expect(keepsQueryString(url("/page/2/?gclid=1"))).toBe(false);
	});

	it("keeps the WordPress-style ?s= search on / and /page/<n>", () => {
		expect(keepsQueryString(url("/?s=love"))).toBe(true);
		expect(keepsQueryString(url("/page/2/?s=love&utm_source=x"))).toBe(true);
	});

	it("keeps queries on search, the admin and actions", () => {
		expect(keepsQueryString(url("/search/?q=x"))).toBe(true);
		expect(keepsQueryString(url("/_emdash/api/content?x=1"))).toBe(true);
		expect(keepsQueryString(url("/_actions/askCoach?x=1"))).toBe(true);
	});

	it("drops queries everywhere else", () => {
		expect(keepsQueryString(url("/about/?utm_source=x"))).toBe(false);
		expect(keepsQueryString(url("/pages/?x=1"))).toBe(false);
	});
});
