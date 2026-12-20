// Ai generated + Gemini
"use strict";

parserFactory.register("shynovels.com", () => new ShynovelsParser());

class ShynovelsParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 3000;
    }

    async getChapterUrls(dom) {
        let chapterLinks = dom.querySelectorAll("div.eplister ul li a");
        return [...chapterLinks].map((link) => {
            let num = link.querySelector(".epl-num")?.textContent.trim() ?? "";
            let title = link.querySelector(".epl-title")?.textContent.trim() ?? "";
            let fullTitle = (title && title !== num)
                ? (num ? `${num} - ${title}` : title)
                : (num || title || link.textContent.trim());
            return {
                sourceUrl: link.href,
                title: fullTitle
            };
        });
    }

    findContent(dom) {
        return dom.querySelector("div.epcontent.entry-content, div.entry-content");
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1.entry-title");
    }

    extractAuthor(dom) {
        let authorRow = [...dom.querySelectorAll("div.serl")].find(
            (row) => row.querySelector(".sername")?.textContent.trim() === "Author"
        );
        let authorElement = authorRow?.querySelector(".serval a")
            ?? authorRow?.querySelector(".serval");
        return authorElement ? authorElement.textContent.trim() : super.extractAuthor(dom);
    }

    extractSubject(dom) {
        let tags = [...dom.querySelectorAll(".sertogenre a")];
        return tags.map(e => e.textContent.trim()).join(", ");
    }

    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, "div.sertothumb");
    }

    getInformationEpubItemChildNodes(dom) {
        return [...dom.querySelectorAll("div.sersys.entry-content")];
    }

    findChapterTitle(dom) {
        let title = dom.querySelector(".epheader h1.entry-title")?.textContent.trim() ?? "";
        let subtitle = dom.querySelector(".epheader .cat-series")?.textContent.trim() ?? "";
        if (title && subtitle && !title.includes(subtitle)) {
            return `${title} - ${subtitle}`;
        }
        return title || subtitle || dom.querySelector("h1.entry-title");
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(
            element,
            "div.kln, div.klnmid, div.sharedaddy, ins.adsbygoogle, script, iframe"
        );
        for (let kofiLink of element.querySelectorAll("a[href*='ko-fi.com']")) {
            let promoDiv = kofiLink.closest("div");
            if (promoDiv && promoDiv !== element) {
                let prev = promoDiv.previousElementSibling;
                if (prev && prev.tagName === "DIV" && prev.textContent.trim() === "") {
                    prev.remove();
                }
                promoDiv.remove();
            }
        }
        super.removeUnwantedElementsFromContentElement(element);
    }
}
