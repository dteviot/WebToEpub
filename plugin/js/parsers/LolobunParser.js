// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("lolobun.com", () => new LolobunParser());

class LolobunParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1500;
    }

    async getChapterUrls(dom) {
        let links = [...dom.querySelectorAll(".catalog-volume a[href*='/n/']")];
        if (links.length === 0) {
            links = [...dom.querySelectorAll("a[href*='/n/']")].filter(a => /\/n\/\d+\/\d+/.test(a.getAttribute("href") || ""));
        }
        let seen = new Set();
        let chapters = [];
        for (let a of links) {
            if (!a.href || seen.has(a.href)) {
                continue;
            }
            seen.add(a.href);
            let isLocked = Boolean(a.querySelector(".vip, .lock, .icon-lock, img[src*='vip'], img[src*='lock']"))
                || a.classList.contains("vip")
                || a.classList.contains("locked");
            chapters.push({
                sourceUrl: a.href,
                title: a.textContent.trim(),
                isIncludeable: !isLocked
            });
        }
        return chapters;
    }

    findContent(dom) {
        return dom.querySelector(".text-content-box")
            || dom.querySelector(".content-box .content")
            || dom.querySelector(".content-container");
    }

    extractTitleImpl(dom) {
        let titleEl = dom.querySelector(".title-name, .share-work-title, h1");
        if (titleEl) {
            return titleEl;
        }
        let pageTitle = dom.querySelector("title")?.textContent || "";
        return pageTitle.replace(/\s+novel\s*[–-].*$/i, "").trim();
    }

    extractAuthor(dom) {
        let author = dom.querySelector(".author-name, .author a, .author");
        return author ? author.textContent.trim() : super.extractAuthor(dom);
    }

    extractDescription(dom) {
        let desc = dom.querySelector(".summary-desc-exp, .share-work-desc, .desc");
        return desc ? desc.textContent.trim() : "";
    }

    findChapterTitle(dom) {
        return dom.querySelector(".title-box .title, .chapter-title, h1");
    }

    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, ".cover, .header-item-cover, .share-cover")
            || dom.querySelector("meta[property='og:image']")?.getAttribute("content")
            || null;
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(
            element,
            ".order-vip-container, .auto-unlock-box, .copy-fallback-text, .reader-bottom-container"
        );
        super.removeUnwantedElementsFromContentElement(element);
    }
}
