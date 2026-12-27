// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("bailiantales.com", () => new BailiantalesParser());

class BailiantalesParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1500;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        let chapters = await this.getChapterUrlsFromMultipleTocPages(
            dom,
            BailiantalesParser.extractPartialChapterList,
            BailiantalesParser.getUrlsOfTocPages,
            chapterUrlsUI
        );
        let tocOrder = dom.querySelector("#novel-toc")?.getAttribute("data-order");
        if (tocOrder?.toUpperCase() === "DESC") {
            chapters.reverse();
        }
        return chapters;
    }

    static extractPartialChapterList(dom) {
        let items = [...dom.querySelectorAll("#novel-toc-list .chapter-item-improved")];
        if (items.length > 0) {
            let chapters = [];
            for (let item of items) {
                let link = item.querySelector("a[href]");
                if (!link) {
                    continue;
                }
                let titleEl = item.querySelector(".jt-toc-title");
                let title = (titleEl?.getAttribute("title") || titleEl?.textContent || link.textContent || "").trim();
                let isOwned = item.querySelector(".jt-row-owned, .jt-just-unlocked") !== null;
                let isLocked = !isOwned && (
                    item.classList.contains("has-row-unlock")
                    || item.classList.contains("chapter-paid")
                    || item.classList.contains("is-locked")
                    || item.classList.contains("locked")
                    || item.hasAttribute("data-jt-unlock")
                    || link.hasAttribute("data-jt-unlock")
                    || link.hasAttribute("data-cost")
                    || item.getAttribute("data-locked") === "true"
                    || item.getAttribute("data-access") === "locked"
                    || item.querySelector("[data-jt-unlock], .jt-row-unlock, .jt-row-price, .jt-lock-badge, .chapter-locked, [data-locked='true']") !== null
                );
                chapters.push({
                    sourceUrl: link.href,
                    title,
                    isIncludeable: !isLocked
                });
            }
            return chapters;
        }
        let fallbackList = dom.querySelector("#novel-toc-list, ul.chapter-list");
        return fallbackList ? util.hyperlinksToChapterList(fallbackList) : [];
    }

    static getUrlsOfTocPages(dom) {
        let urls = [];
        let seen = new Set();
        let currentUrl = new URL(dom.baseURI);
        currentUrl.hash = "";
        seen.add(currentUrl.href);

        let options = [...dom.querySelectorAll("nav.jt-pagination select.jt-page-jump option[data-jt-url]")];
        if (options.length > 0) {
            for (let opt of options) {
                if (opt.selected) {
                    continue;
                }
                let rawUrl = opt.getAttribute("data-jt-url");
                if (!rawUrl) {
                    continue;
                }
                let u = new URL(rawUrl, dom.baseURI);
                u.hash = "";
                if (!seen.has(u.href)) {
                    seen.add(u.href);
                    urls.push(u.href);
                }
            }
            return urls;
        }

        let pageLinks = [...dom.querySelectorAll("nav.jt-pagination a[data-jt-page], nav.jt-pagination a[href*='toc_page=']")];
        let maxPage = pageLinks.reduce((max, a) => {
            let p = parseInt(a.getAttribute("data-jt-page") || new URL(a.href, dom.baseURI).searchParams.get("toc_page"), 10);
            return Number.isFinite(p) && p > max ? p : max;
        }, 1);
        for (let p = 2; p <= maxPage; p++) {
            let u = new URL(dom.baseURI);
            u.searchParams.set("toc_page", String(p));
            u.hash = "";
            if (!seen.has(u.href)) {
                seen.add(u.href);
                urls.push(u.href);
            }
        }
        return urls;
    }

    findContent(dom) {
        return dom.querySelector("div.chapter-content div.protected-content")
            || dom.querySelector("div.chapter-content")
            || dom.querySelector("article");
    }

    findChapterTitle(dom) {
        return dom.querySelector("div.chapter-header h1, h1.title, h1");
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(element,
            ".support-line, .jt-asks, .chapter-bottom-nav, .chapter-nav, #chapter-dropdown, .post-navigation");
        super.removeUnwantedElementsFromContentElement(element);
    }

    extractTitleImpl(dom) {
        return dom.querySelector(".jt-novel-details h1, h1");
    }

    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, ".jt-novel-cover-col");
    }

    extractAuthor(dom) {
        let author = dom.querySelector(".jt-novel-author");
        return author?.textContent?.trim().replace(/^By\s+/i, "") || super.extractAuthor(dom);
    }

    extractSubject(dom) {
        let tags = [...dom.querySelectorAll(".jt-novel-details a[href*='/genre/'], .jt-novel-details a[href*='/tag/']")]
            .map(a => a.textContent.trim())
            .filter(Boolean);
        return [...new Set(tags)].join(", ");
    }

    getInformationEpubItemChildNodes(dom) {
        let synopsis = [...dom.querySelectorAll(".jt-hero-synopsis p")]
            .filter(p => p.textContent.trim().length > 0);
        return synopsis.length > 0 ? synopsis : [...dom.querySelectorAll("article p")];
    }

    extractDescription(dom) {
        return this.getInformationEpubItemChildNodes(dom)
            .map(p => p.textContent.trim())
            .filter(text => text.length > 0)
            .join("\n\n");
    }
}
