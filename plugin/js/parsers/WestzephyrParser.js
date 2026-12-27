// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("westzephyr.co.uk", () => new WestzephyrParser());

class WestzephyrParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
    }

    async getChapterUrls(dom) {
        let links = [...dom.querySelectorAll("a[href*='/chapter/']")];
        let byUrl = new Map();
        for (let a of links) {
            if (!a.href || byUrl.has(a.href)) {
                continue;
            }
            let title = a.textContent.replace(/\s+/g, " ").trim();
            if (!title) {
                continue;
            }
            byUrl.set(a.href, {
                sourceUrl: a.href,
                title
            });
        }
        return [...byUrl.values()].sort((a, b) => {
            let matchA = a.sourceUrl.match(/\/chapter\/(\d+(?:\.\d+)?)/);
            let matchB = b.sourceUrl.match(/\/chapter\/(\d+(?:\.\d+)?)/);
            if (matchA && matchB) {
                return parseFloat(matchA[1]) - parseFloat(matchB[1]);
            }
            return 0;
        });
    }

    findContent(dom) {
        return dom.querySelector("div.chapter-body");
    }

    findChapterTitle(dom) {
        return dom.querySelector("h1");
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1") || super.extractTitleImpl(dom);
    }

    extractDescription(dom) {
        return dom.querySelector("meta[property='og:description']")?.content?.trim()
            || super.extractDescription(dom);
    }

    findCoverImageUrl(dom) {
        return dom.querySelector("meta[property='og:image']")?.content || null;
    }
}
