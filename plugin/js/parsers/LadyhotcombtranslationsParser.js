// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("ladyhotcombtranslations.com", () => new LadyhotcombtranslationsParser());

class LadyhotcombtranslationsParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        let chapters = this.extractPartialChapterList(dom);
        let urlsOfTocPages = this.getUrlsOfTocPages(dom);
        if (urlsOfTocPages.length > 0) {
            chapters = await this.getChaptersFromAllTocPages(
                chapters,
                this.extractPartialChapterList,
                urlsOfTocPages,
                chapterUrlsUI
            );
        }
        return chapters.reverse();
    }

    extractPartialChapterList(dom) {
        let links = [...dom.querySelectorAll(".pt-cv-content-item a, .pt-cv-title a")];
        let seen = new Set();
        let chapters = [];
        for (let a of links) {
            if (!a.href || seen.has(a.href)) {
                continue;
            }
            seen.add(a.href);
            chapters.push(util.hyperLinkToChapter(a));
        }
        if (chapters.length === 0) {
            let content = dom.querySelector(".entry-content");
            if (content) {
                return util.hyperlinksToChapterList(content);
            }
        }
        return chapters;
    }

    getUrlsOfTocPages(dom) {
        let pagination = dom.querySelector("ul.pt-cv-pagination[data-totalpages]");
        if (!pagination) {
            return [];
        }
        let totalPages = parseInt(pagination.getAttribute("data-totalpages"), 10);
        if (!Number.isFinite(totalPages) || totalPages <= 1) {
            return [];
        }
        let urls = [];
        for (let page = 2; page <= totalPages; page++) {
            let url = new URL(dom.baseURI);
            url.searchParams.set("_page", String(page));
            urls.push(url.href);
        }
        return urls;
    }

    findContent(dom) {
        return dom.querySelector("article .entry-content")
            || dom.querySelector(".entry-content");
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1.page-title, h1.entry-title, .entry-header h1")
            || dom.querySelector("meta[property='og:title']")?.getAttribute("content");
    }

    findChapterTitle(dom) {
        return dom.querySelector("h1.entry-title, h1.page-title, .entry-header h1");
    }

    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, ".entry-content, .ct-featured-image")
            || dom.querySelector("meta[property='og:image']")?.getAttribute("content")
            || null;
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(
            element,
            ".sharedaddy, .jp-relatedposts, .code-block, .pt-cv-wrapper, .post-navigation"
        );
        super.removeUnwantedElementsFromContentElement(element);
    }
}
