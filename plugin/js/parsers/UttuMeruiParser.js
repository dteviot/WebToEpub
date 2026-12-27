// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("uttu.merui.net", () => new UttuMeruiParser());

class UttuMeruiParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
        this.cachedChapters = new Map();
    }

    parseChaptersData(dom) {
        let script = dom.querySelector("script#chaptersData");
        if (!script) {
            return [];
        }
        try {
            let parsed = JSON.parse(script.textContent);
            return Array.isArray(parsed?.chapters) ? parsed.chapters : [];
        } catch {
            return [];
        }
    }

    async getChapterUrls(dom) {
        let baseUrl = new URL(dom.baseURI);
        let chaptersData = this.parseChaptersData(dom);
        if (chaptersData.length > 0) {
            return this.buildChapterListFromData(chaptersData, baseUrl);
        }

        // Hub page (e.g., /story/main/chapter-0/ or /story/main/): find episode links
        let partLinks = [...dom.querySelectorAll("a[href*='?part=']")];
        if (partLinks.length > 0) {
            let firstHref = partLinks[0].href;
            let epDom = (await HttpClient.wrapFetch(firstHref)).responseXML;
            let epData = this.parseChaptersData(epDom);
            if (epData.length > 0) {
                return this.buildChapterListFromData(epData, new URL(firstHref));
            }
            return partLinks.map(a => util.hyperLinkToChapter(a));
        }

        let storyLinks = [...dom.querySelectorAll("a[href*='/story/']")];
        let seen = new Set();
        let chapters = [];
        for (let a of storyLinks) {
            if (!a.href || seen.has(a.href) || a.href === dom.baseURI) {
                continue;
            }
            seen.add(a.href);
            chapters.push(util.hyperLinkToChapter(a));
        }
        return chapters;
    }

    buildChapterListFromData(chaptersData, pageUrl) {
        this.cachedChapters.clear();
        return chaptersData.map((ch, idx) => {
            let u = new URL(pageUrl.href);
            u.searchParams.set("part", String(idx + 1));
            let title = ch.number
                ? `${ch.number} - ${ch.title || `Part ${idx + 1}`}`
                : (ch.title || `Part ${idx + 1}`);
            this.cachedChapters.set(u.href, { title, content: ch.content || "" });
            return {
                sourceUrl: u.href,
                title: title
            };
        });
    }

    async fetchChapter(url) {
        let entry = this.cachedChapters.get(url);
        if (!entry) {
            let dom = (await HttpClient.wrapFetch(url)).responseXML;
            let chaptersData = this.parseChaptersData(dom);
            if (chaptersData.length > 0) {
                let partParam = parseInt(new URL(url).searchParams.get("part") || "1", 10);
                let idx = Number.isFinite(partParam) ? Math.max(0, partParam - 1) : 0;
                let ch = chaptersData[idx] || chaptersData[0];
                entry = {
                    title: ch?.title || `Part ${idx + 1}`,
                    content: ch?.content || ""
                };
            } else {
                return dom;
            }
        }

        let newDoc = Parser.makeEmptyDocForContent(url);
        let h1 = newDoc.dom.createElement("h1");
        h1.textContent = entry.title;
        newDoc.content.appendChild(h1);
        let sanitized = util.sanitize(entry.content);
        util.moveChildElements(sanitized.body, newDoc.content);
        return newDoc.dom;
    }

    findContent(dom) {
        return Parser.findConstructedContent(dom)
            || dom.querySelector("#storyContainer")
            || dom.querySelector("main");
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1#storyHeaderTitle, h1")
            || dom.querySelector("meta[property='og:title']")?.getAttribute("content");
    }

    findCoverImageUrl(dom) {
        return dom.querySelector("meta[property='og:image']")?.getAttribute("content") || null;
    }
}
