"use strict";

parserFactory.register("novelonomicon.com", () => new NovelonomiconParser());

class NovelonomiconParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
    }

    extractLockedChapterUrls(dom) {
        let locked = new Set();
        let script = dom.querySelector("script#aguq-chapter-list-js-extra");
        if (!script) {
            return locked;
        }
        let code = script.textContent || "";
        let src = script.getAttribute("src") || "";
        let b64Match = src.match(/^data:[^;]*;base64,(.+)$/i);
        if (b64Match) {
            try {
                code = atob(b64Match[1]);
            } catch {
                return locked;
            }
        }
        let jsonMatch = code.match(/var\s+aguqChapterList\s*=\s*(\{[\s\S]*?\});/);
        if (!jsonMatch) {
            return locked;
        }
        try {
            let data = JSON.parse(jsonMatch[1]);
            let now = Date.now();
            for (let item of data.locked ?? []) {
                if (item?.href && (item.unlockAt == null || item.unlockAt > now)) {
                    locked.add(util.normalizeUrlForCompare(item.href));
                }
            }
        } catch {
            // Ignore malformed script payload
        }
        return locked;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        let cards = [...dom.querySelectorAll(".ag-novel-chapter-grid a.ag-novel-chapter-card")];
        if (cards.length > 0) {
            let lockedUrls = this.extractLockedChapterUrls(dom);
            let chapters = cards.map(a => {
                let isLocked = a.classList.contains("aguq-locked-card")
                    || a.querySelector(".aguq-lock-badge") !== null
                    || lockedUrls.has(util.normalizeUrlForCompare(a.href));
                return {
                    sourceUrl: a.href,
                    title: a.querySelector(".ag-novel-chapter-card-num")?.textContent.trim()
                        || a.getAttribute("title")?.trim()
                        || a.textContent.trim(),
                    isIncludeable: !isLocked
                };
            });
            let firstIdx = parseInt(cards[0].getAttribute("data-order-index"), 10);
            let lastIdx = parseInt(cards[cards.length - 1].getAttribute("data-order-index"), 10);
            if (!Number.isNaN(firstIdx) && !Number.isNaN(lastIdx) && firstIdx > lastIdx) {
                chapters.reverse();
            }
            return chapters;
        }

        // Legacy archive layout fallback
        return (await this.getChapterUrlsFromMultipleTocPages(dom,
            this.extractPartialChapterList,
            this.getUrlsOfTocPages,
            chapterUrlsUI
        )).reverse();
    }

    getUrlsOfTocPages(dom) {
        let urls = [];
        let lastLink = [...dom.querySelectorAll("div.pages-nav a")];
        if (lastLink.length === 0) {
            urls.push(dom.baseURI);
            return urls;
        }

        let indexUrl = lastLink.at(-1).baseURI;
        let href = lastLink.at(-1).href;
        if (lastLink.length >= 2 && lastLink.at(-1).href < lastLink.at(-2).href) {
            href = lastLink.at(-2).href;
        }
        let match = href.match(/page\/(\d+)\//);
        let max = match ? parseInt(match[1], 10) : 1;

        let index = href.lastIndexOf("/", href.length - 2);
        let base = href.substring(0, index + 1);

        urls.push(indexUrl);
        for (let i = 2; i <= max; ++i) {
            urls.push(base + i + "/");
        }
        return urls;
    }

    extractPartialChapterList(dom) {
        return [...dom.querySelectorAll("#masonry-grid .entry-archives-header h2 a")]
            .map(a => util.hyperLinkToChapter(a));
    }

    findContent(dom) {
        return dom.querySelector("div.ag-content-body, #the-post div.entry-content.entry.clearfix");
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1.ag-novel-home-title, h1");
    }

    extractAuthor(dom) {
        let rows = [...dom.querySelectorAll("dl.ag-novel-home-meta > div")];
        let authorRow = rows.find(div => /^\s*Author\s*$/i.test(div.querySelector("dt")?.textContent ?? ""));
        let author = authorRow?.querySelector("dd")?.textContent.trim();
        return author || super.extractAuthor(dom);
    }

    extractSubject(dom) {
        let tags = [...dom.querySelectorAll(".ag-novel-home-tags .ag-novel-home-tag")]
            .map(el => el.textContent.trim())
            .filter(Boolean);
        return tags.join(", ");
    }

    findChapterTitle(dom) {
        return dom.querySelector("h1.ag-single-title, h1");
    }

    findCoverImageUrl(dom) {
        let coverBtn = dom.querySelector(".ag-novel-home-cover-bookmark[data-cover]");
        if (coverBtn?.getAttribute("data-cover")) {
            return coverBtn.getAttribute("data-cover");
        }
        let img = dom.querySelector(".ag-novel-home-cover img");
        if (img) {
            let dataSrc = img.getAttribute("data-src");
            if (dataSrc && !dataSrc.startsWith("data:")) {
                return dataSrc;
            }
            if (img.src && !img.src.startsWith("data:")) {
                return img.src;
            }
        }
        return util.getFirstImgSrc(dom, ".td-module-image a")
            || dom.querySelector("meta[property='og:image']")?.getAttribute("content")
            || null;
    }

    getInformationEpubItemChildNodes(dom) {
        let synopsis = dom.querySelectorAll(".ag-novel-home-synopsis-body, .taxonomy-description");
        return [...synopsis];
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(
            element,
            ".ag-ad-zone, .ag-ad-rotate-target, #the-post .da-reactions-outer, #the-post .stream-item-below-post-content"
        );
        this.removeChapterNavLinks(element);
        super.removeUnwantedElementsFromContentElement(element);
    }

    removeChapterNavLinks(element) {
        const navLabelPattern = /^(?:<<|«|<)?\s*(?:prev(?:ious)?(?:\s+chapter)?|toc|table\s+of\s+contents|index|next(?:\s+chapter)?)\s*(?:>>|»|>)?$/i;
        for (let btn of [...element.querySelectorAll("a.su-button")]) {
            if (navLabelPattern.test(btn.textContent.trim())) {
                let parent = btn.parentElement;
                btn.remove();
                if (parent && parent !== element && parent.tagName === "P"
                    && parent.textContent.replace(/[|\s\u00a0/·•\-–—]+/g, "") === ""
                    && parent.querySelectorAll("img").length === 0) {
                    parent.remove();
                }
            }
        }
        let isNavBlock = (el) => {
            if (!el || (el.tagName !== "P" && el.tagName !== "DIV")) {
                return false;
            }
            let links = [...el.querySelectorAll("a")];
            if (links.length === 0 || el.querySelector("img")) {
                return false;
            }
            if (!links.every(a => navLabelPattern.test(a.textContent.trim()))) {
                return false;
            }
            let clone = el.cloneNode(true);
            util.removeElements(clone.querySelectorAll("a"));
            return clone.textContent.replace(/[|\s\u00a0/·•\-–—]+/g, "") === "";
        };
        while (element.firstElementChild && isNavBlock(element.firstElementChild)) {
            element.firstElementChild.remove();
        }
        while (element.lastElementChild && isNavBlock(element.lastElementChild)) {
            element.lastElementChild.remove();
        }
    }

    cleanInformationNode(node) {
        util.removeChildElementsMatchingSelector(node, ".su-spoiler");
        return node;
    }
}
