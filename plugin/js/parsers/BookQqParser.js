// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("book.qq.com", () => new BookQqParser());

class BookQqParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
    }

    async getChapterUrls(dom) {
        let links = [...dom.querySelectorAll("li.list a.list-a[href*='/book-read/']")];
        let byUrl = new Map();
        for (let link of links) {
            let href = link.href;
            if (!href || byUrl.has(href)) {
                continue;
            }
            let titleEl = link.querySelector(".name") || link;
            let title = titleEl.textContent.replace(/\s+/g, " ").trim();
            let isLocked = link.closest("li")?.querySelector(".vip, .lock, .icon-lock") !== null;
            byUrl.set(href, {
                sourceUrl: href,
                title,
                isIncludeable: !isLocked
            });
        }
        return [...byUrl.values()].sort((a, b) => {
            let numA = parseInt(new URL(a.sourceUrl).pathname.split("/").filter(Boolean).pop(), 10);
            let numB = parseInt(new URL(b.sourceUrl).pathname.split("/").filter(Boolean).pop(), 10);
            if (Number.isFinite(numA) && Number.isFinite(numB)) {
                return numA - numB;
            }
            return 0;
        });
    }

    findContent(dom) {
        return dom.querySelector("#article.chapter-content, #article, .chapter-content");
    }

    findChapterTitle(dom) {
        return dom.querySelector("h1.chapter-title, .read-header h1");
    }

    removeUnwantedElementsFromContentElement(element) {
        element.removeAttribute("style");
        element.querySelectorAll("[style]").forEach(el => el.removeAttribute("style"));
        super.removeUnwantedElementsFromContentElement(element);
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1.book-title, h1");
    }

    extractAuthor(dom) {
        let author = dom.querySelector("a.author");
        return author ? author.textContent.replace(/著\s*$/, "").trim() : super.extractAuthor(dom);
    }

    extractLanguage() {
        return "zh";
    }

    extractDescription(dom) {
        return dom.querySelector(".book-intro")?.textContent?.trim() || super.extractDescription(dom);
    }

    findCoverImageUrl(dom) {
        return dom.querySelector("img.ypc-book-cover")?.src || null;
    }
}
