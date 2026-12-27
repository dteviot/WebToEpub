// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("moonwhalecove.com", () => new MoonwhalecoveParser());

class MoonwhalecoveParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
    }

    async getChapterUrls(dom) {
        let rows = [...dom.querySelectorAll("#story-chapters .chapter-row")];
        let chapters = [];
        for (let row of rows) {
            let link = row.querySelector("a.chapter-row__link[href]");
            if (!link) {
                continue;
            }
            let titleEl = row.querySelector(".chapter-row__title") || link;
            let title = titleEl.textContent.replace(/\s+/g, " ").trim();
            let isLocked = row.classList.contains("chapter-row--locked")
                || row.classList.contains("is-locked")
                || row.querySelector(".fa-lock, .chapter-lock, [data-locked='true']") !== null;
            chapters.push({
                sourceUrl: link.href,
                title,
                isIncludeable: !isLocked
            });
        }
        return chapters;
    }

    findContent(dom) {
        return dom.querySelector("div[data-pearl-reading-body], article.rv-sheet");
    }

    findChapterTitle(dom, webPage) {
        return dom.querySelector("h1.rv-title, .rv-title, article.rv-sheet h1")?.textContent?.trim()
            || webPage?.title
            || null;
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(
            element,
            ".rv-bar, .rv-eyebrow, .rv-facts, .rv-divider, .skip-tts, .comments-title"
        );
        super.removeUnwantedElementsFromContentElement(element);
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1#story-title, h1");
    }

    extractSubject(dom) {
        let tags = [...dom.querySelectorAll(".sv-chips--tags a.sv-chip")]
            .map(a => a.textContent.replace(/^#/, "").trim())
            .filter(Boolean);
        return [...new Set(tags)].join(", ");
    }

    extractDescription(dom) {
        return dom.querySelector(".synopsis-wrap")?.textContent?.trim()
            || dom.querySelector("meta[property='og:description']")?.content?.trim()
            || "";
    }

    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, ".story-cover")
            || dom.querySelector("meta[property='og:image']")?.content
            || null;
    }
}
