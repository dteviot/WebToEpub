// Ai generated + Gemini
"use strict";

parserFactory.register("mochistar.org", () => new MochistarParser());

class MochistarParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 2000;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        let toc = dom.querySelector("#novel-toc");
        let isDesc = toc?.getAttribute("data-order")?.toUpperCase() === "DESC";
        let currentPage = toc?.getAttribute("data-page") || "1";
        let pageOptions = [...dom.querySelectorAll("#novel-toc-control select.jt-page-jump option[data-jt-url]")];

        let chapters = [];
        if (pageOptions.length <= 1) {
            chapters = this.extractPartialChapterList(dom);
        } else {
            for (let option of pageOptions) {
                let pageNum = option.value;
                let pageChapters;
                if (pageNum === currentPage) {
                    pageChapters = this.extractPartialChapterList(dom);
                } else {
                    let pageUrl = new URL(option.getAttribute("data-jt-url"), dom.baseURI).href;
                    if (chapters.length > 0) {
                        await this.rateLimitDelay();
                    }
                    let pageDom = (await HttpClient.wrapFetch(pageUrl)).responseXML;
                    pageChapters = this.extractPartialChapterList(pageDom);
                }
                chapters.push(...pageChapters);
                chapterUrlsUI?.showTocProgress(pageChapters);
            }
        }

        return isDesc ? chapters.reverse() : chapters;
    }

    extractPartialChapterList(dom) {
        return [...dom.querySelectorAll("#novel-toc-list .chapter-item-improved")]
            .map(item => {
                let link = item.querySelector("a");
                if (!link?.href) {
                    return null;
                }
                let title = item.querySelector("h4.jt-toc-title")?.textContent.trim()
                    || link.getAttribute("title")?.trim()
                    || link.textContent.trim();
                let isLocked = item.classList.contains("has-row-unlock")
                    || item.querySelector(".jt-row-unlock, .text-premium") !== null;
                return {
                    sourceUrl: link.href,
                    title,
                    isIncludeable: !isLocked
                };
            })
            .filter(Boolean);
    }

    findContent(dom) {
        return dom.querySelector("div.chapter-content");
    }

    findChapterTitle(dom) {
        return dom.querySelector("div.chapter-header h1");
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(
            element,
            ".watermark-hidden, [data-watermark], .jt-in-content-ad, script"
        );
        super.removeUnwantedElementsFromContentElement(element);
    }

    extractTitleImpl(dom) {
        return dom.querySelector(".jt-novel-details h1, section.novel-hero h1");
    }

    extractAuthor(dom) {
        let author = dom.querySelector(".jt-novel-details .jt-tr-byline strong");
        return author?.textContent?.trim() || super.extractAuthor(dom);
    }

    extractSubject(dom) {
        let tags = [...dom.querySelectorAll(".genre-tag, .jt-tags a.jt-tag")]
            .map(el => el.textContent.trim())
            .filter(Boolean);
        return [...new Set(tags)].join(", ");
    }

    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, ".jt-novel-cover-col")
            || dom.querySelector("meta[property='og:image']")?.getAttribute("content")
            || null;
    }

    getInformationEpubItemChildNodes(dom) {
        return [...dom.querySelectorAll(".synopsis-content")];
    }
}
