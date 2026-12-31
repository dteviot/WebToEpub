"use strict";

parserFactory.register("shinningnoveltranslations.com", () => new ShinningnoveltranslationsParser());
parserFactory.register("shiningnoveltranslations.com", () => new ShinningnoveltranslationsParser());

class ShinningnoveltranslationsParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        let chapters = this.extractPartialChapterList(dom, false);
        let urlsOfTocPages = this.getUrlsOfTocPages(dom);
        if (urlsOfTocPages.length > 0) {
            chapters = await this.getChaptersFromAllTocPages(
                chapters,
                d => this.extractPartialChapterList(d, true),
                urlsOfTocPages,
                chapterUrlsUI
            );
        }

        // Deduplicate across TOC pages while preserving order
        let seen = new Set();
        chapters = chapters.filter(ch => {
            if (!ch.sourceUrl || seen.has(ch.sourceUrl)) {
                return false;
            }
            seen.add(ch.sourceUrl);
            return true;
        });

        if (this.isDescendingOrder(chapters)) {
            chapters.reverse();
        }
        return chapters;
    }

    isDescendingOrder(chapters) {
        let asc = 0;
        let desc = 0;
        let prevNum = null;
        for (let ch of chapters) {
            let num = this.extractChapterNumber(ch.title);
            if (num === null) {
                continue;
            }
            if (prevNum !== null) {
                let diff = num - prevNum;
                if (diff > 0 && diff <= 10) {
                    asc++;
                } else if (diff < 0 && diff >= -10) {
                    desc++;
                }
            }
            prevNum = num;
        }
        return desc > asc;
    }

    getUrlsOfTocPages(dom) {
        let baseNormalized = util.normalizeUrlForCompare(dom.baseURI);
        let links = [...dom.querySelectorAll(".post-nav-links a.post-page-numbers[href]")];
        let seen = new Set([baseNormalized]);
        let urls = [];
        for (let a of links) {
            let norm = util.normalizeUrlForCompare(a.href);
            if (!seen.has(norm)) {
                seen.add(norm);
                urls.push(a.href);
            }
        }
        return urls;
    }

    extractPartialChapterList(dom, isContinuationPage) {
        let content = dom.querySelector(".entry-content");
        if (!content) {
            return [];
        }
        let host = new URL(dom.baseURI).hostname.replace(/^www\./, "");
        let baseNormalized = util.normalizeUrlForCompare(dom.baseURI);
        let hasFreeHeading = [...content.children].some(el => {
            let tag = el.tagName.toLowerCase();
            return (/^h[1-6]$/.test(tag) || (tag === "p" && !el.querySelector("a")))
                && /\bfree\b/i.test(el.textContent.trim());
        });
        let isFree = isContinuationPage ? true : !hasFreeHeading;
        let seen = new Set();
        let chapters = [];

        for (let el of content.children) {
            if (el.classList.contains("post-nav-links")
                || el.classList.contains("sharedaddy")
                || el.classList.contains("jp-relatedposts")
                || el.classList.contains("post-likes-widget")
                || el.classList.contains("wpcnt")) {
                continue;
            }
            let tag = el.tagName.toLowerCase();
            let text = el.textContent.trim();

            if (/^h[1-6]$/.test(tag) || (tag === "p" && !el.querySelector("a"))) {
                if (/\bfree\b/i.test(text)) {
                    isFree = true;
                    continue;
                }
                if (/\b(?:member|paid|advance|premium|sponsor|locked|vip)\b/i.test(text)) {
                    isFree = false;
                    continue;
                }
            }

            if (el.classList.contains("wp-block-buttons") || el.classList.contains("wp-block-button")) {
                continue;
            }

            let elementIsFree = isFree;
            let toggleTitle = el.querySelector(".wp-block-ub-content-toggle-accordion-title-wrap")?.textContent?.trim() || "";
            if (toggleTitle) {
                if (/\b(?:member|paid|advance|premium|sponsor|locked|vip)\b/i.test(toggleTitle)) {
                    elementIsFree = false;
                } else if (/\bfree\b/i.test(toggleTitle)) {
                    elementIsFree = true;
                }
            }

            let links = [...el.querySelectorAll("a[href]")];
            for (let a of links) {
                if (a.classList.contains("wp-block-button__link")
                    || a.classList.contains("wp-element-button")
                    || a.classList.contains("post-page-numbers")) {
                    continue;
                }
                let href = a.href;
                if (!href || seen.has(href)) {
                    continue;
                }
                let linkHost;
                try {
                    linkHost = new URL(href).hostname.replace(/^www\./, "");
                } catch {
                    continue;
                }
                if (linkHost !== host && !linkHost.includes("shiningnoveltranslations.com") && !linkHost.includes("shinningnoveltranslations.com")) {
                    continue;
                }
                if (util.normalizeUrlForCompare(href) === baseNormalized) {
                    continue;
                }
                if (/\/(?:pricing|account|about|contact|wp-login|tag|category|genre|author)\b/i.test(href)) {
                    continue;
                }
                let title = a.textContent.trim();
                if (!title) {
                    continue;
                }
                seen.add(href);
                chapters.push({
                    sourceUrl: href,
                    title: title,
                    isIncludeable: elementIsFree
                });
            }
        }
        return chapters;
    }

    extractChapterNumber(title) {
        let match = title.match(/\b(?:chapter|ch\.?)\s*(\d+)/i);
        return match ? parseInt(match[1], 10) : null;
    }

    extractTitleImpl(dom) {
        return dom.querySelector(".wp-block-post-title")?.textContent?.trim()
            || dom.querySelector("meta[property='og:title']")?.getAttribute("content")?.trim()
            || null;
    }

    findChapterTitle(dom) {
        return dom.querySelector(".entry-content h2.wp-block-heading, .entry-content h1")
            || dom.querySelector(".wp-block-post-title");
    }

    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, ".entry-content .wp-block-image")
            || dom.querySelector("meta[property='og:image']")?.getAttribute("content")
            || null;
    }

    getInformationEpubItemChildNodes(dom) {
        return [...dom.querySelectorAll(".entry-content")];
    }

    findContent(dom) {
        return dom.querySelector(".entry-content");
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(
            element,
            ".wp-block-columns, .wp-block-buttons, .sharedaddy, .jp-relatedposts, .post-likes-widget, .post-likes-widget-placeholder"
        );
        super.removeUnwantedElementsFromContentElement(element);
    }

    removeNextAndPreviousChapterHyperlinks(webPage, content) {
        util.removeElements(content.querySelectorAll(".wp-block-columns"));
        RoyalRoadParser.removeOlderChapterNavJunk(content);
    }
}
