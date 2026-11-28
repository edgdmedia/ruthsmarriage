import { afterEach, describe, expect, it } from "vitest";
import { absoluteUrl, displayUrl, originalUrl } from "../src/lib/media-url";

afterEach(() => {
	delete process.env.MEDIA_PUBLIC_URL;
});

describe("media URLs", () => {
	it("keeps EmDash's media route when MEDIA_PUBLIC_URL is unset", () => {
		expect(originalUrl("01ABC.jpg")).toBe("/_emdash/api/media/file/01ABC.jpg");
		expect(displayUrl("01ABC.jpg")).toBe("/_emdash/api/media/file/01ABC.jpg");
	});

	it("links the original and a resized WebP on the media domain", () => {
		process.env.MEDIA_PUBLIC_URL = "https://media.ruthsmarriage.com/";
		expect(originalUrl("01ABC.jpg")).toBe("https://media.ruthsmarriage.com/01ABC.jpg");
		expect(displayUrl("01ABC.jpg")).toBe(
			"https://media.ruthsmarriage.com/cdn-cgi/image/width=1200,fit=scale-down,format=webp,quality=75,onerror=redirect/01ABC.jpg",
		);
	});

	it("links AVIF, SVG and GIF originals instead of transforming them", () => {
		process.env.MEDIA_PUBLIC_URL = "https://media.ruthsmarriage.com";
		expect(displayUrl("logo.svg")).toBe("https://media.ruthsmarriage.com/logo.svg");
		expect(displayUrl("a.AVIF")).toBe("https://media.ruthsmarriage.com/a.AVIF");
	});

	it("encodes each part of the key but keeps its slashes", () => {
		process.env.MEDIA_PUBLIC_URL = "https://media.ruthsmarriage.com";
		expect(originalUrl("wp/My Photo.jpg")).toBe("https://media.ruthsmarriage.com/wp/My%20Photo.jpg");
	});

	it("makes only site-relative URLs absolute", () => {
		expect(absoluteUrl("/assets/a.png", "https://ruthsmarriage.com")).toBe("https://ruthsmarriage.com/assets/a.png");
		expect(absoluteUrl("https://media.ruthsmarriage.com/a.png", "https://ruthsmarriage.com")).toBe(
			"https://media.ruthsmarriage.com/a.png",
		);
	});
});
