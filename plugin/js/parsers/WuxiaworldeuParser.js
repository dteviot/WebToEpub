"use strict";

// Patched for the wuxiaworld.eu rebuild of 2026-11-27:
//  - /api/chapters/<slug>/ no longer exists, so the chapter list is built from the
//    chapter URL pattern /chapter/<slug>-<n> for n = 1..last
//  - chapter text is now in #chapter-content (was #chapterText)

parserFactory.register("wuxiaworld.eu", () => new WuxiaworldeuParser());
parserFactory.register("wuxia.click", () => new WuxiaworldeuParser());

class WuxiaworldeuParser extends Parser {
    constructor() {
        super();
    }

    async getChapterUrls(dom) {
        let url = new URL(dom.baseURI);
        let slug = WuxiaworldeuParser.findNovelSlug(url);
        let last = WuxiaworldeuParser.findLastChapterNumber(dom, slug);
        if (last === null) {
            last = await WuxiaworldeuParser.fetchLastChapterNumber(dom, url.origin);
        }
        let chapters = [];
        for (let n = 1; n <= last; ++n) {
            chapters.push({
                sourceUrl: `${url.origin}/chapter/${slug}-${n}`,
                title: `Chapter ${n}`
            });
        }
        return chapters;
    }

    // works from either /novel/<slug> or /chapter/<slug>-<n>
    static findNovelSlug(url) {
        let parts = url.pathname.split("/").filter(s => s !== "");
        let slug = parts[1] ?? "";
        return (parts[0] === "chapter") ? slug.replace(/-\d+$/, "") : slug;
    }

    static findLastChapterNumber(dom, slug) {
        let escaped = slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        let re = new RegExp(`/chapter/${escaped}-(\\d+)(?:[/?#]|$)`);
        let numbers = [...dom.querySelectorAll("a[href*='/chapter/']")]
            .map(a => re.exec(a.getAttribute("href") ?? ""))
            .filter(m => m !== null)
            .map(m => parseInt(m[1]));
        // chapter pages show "Chapter 91 of 158"
        let ofMatch = /Chapter\s+\d+\s+of\s+(\d+)/.exec(dom.body?.textContent ?? "");
        if (ofMatch !== null) {
            numbers.push(parseInt(ofMatch[1]));
        }
        return (0 < numbers.length) ? Math.max(...numbers) : null;
    }

    static async fetchLastChapterNumber(dom, origin) {
        let novelId = null;
        for (let script of dom.querySelectorAll("script[type='application/json']")) {
            try {
                novelId = JSON.parse(script.textContent)?.props?.pageProps?.novel?.id ?? null;
            } catch (e) {
                // not the script we want
            }
            if (novelId !== null) {
                break;
            }
        }
        if (novelId === null) {
            throw new Error("Unable to find the novel's chapter count on this page. Open the novel's main page (the one with /novel/ in the address) and try again.");
        }
        let input = encodeURIComponent(JSON.stringify({ "0": { json: { novelId: novelId } } }));
        let url = `${origin}/api/trpc/chapter.runs?batch=1&input=${input}`;
        let json = (await HttpClient.fetchJson(url)).json;
        return json[0].result.data.json.last;
    }

    findContent(dom) {
        return dom.querySelector("#chapter-content");
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1");
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(element, "div.mantine-Group-root, div.mantine-Container-root");
        super.removeUnwantedElementsFromContentElement(element);
    }

    findChapterTitle(dom) {
        return dom.querySelector("h1");
    }

    findCoverImageUrl(dom) {
        let img = dom.querySelector("img[src*='/covers/']");
        return img?.getAttribute("src") ?? null;
    }
}
