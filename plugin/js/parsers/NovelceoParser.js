// Ai generated + Gemini
"use strict";

parserFactory.register("novelceo.com", () => new NovelceoParser());

class NovelceoParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
    }

    async getChapterUrls(dom) {
        let novelId = dom.querySelector("#rating[data-novel-id]")?.getAttribute("data-novel-id")
            || new URL(dom.baseURI).pathname.split("/").filter(Boolean).pop();
        let url = `https://novelceo.com/ajax/chapter-archive?novelId=${encodeURIComponent(novelId)}`;
        let xhr = await HttpClient.wrapFetch(url);
        let chapters = this.extractChapterList(xhr.responseXML);
        return chapters.length > 0 ? chapters : this.extractChapterList(dom);
    }

    extractChapterList(dom) {
        let template = dom.querySelector("template[data-chapter-item-template]");
        let root = template?.content ?? dom;
        return [...root.querySelectorAll("li.chapter-list-item a, ul.list-chapter a")].map(a => ({
            sourceUrl: a.href || a.getAttribute("href"),
            title: a.querySelector(".chapter-title")?.textContent.trim()
                || a.getAttribute("title")?.trim()
                || a.textContent.trim()
        }));
    }

    findContent(dom) {
        return dom.querySelector("div#chr-content");
    }

    findChapterTitle(dom) {
        return dom.querySelector("a.chr-title") || dom.querySelector("h2");
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(element, "div.js-ad-slot, script, ins");
        super.removeUnwantedElementsFromContentElement(element);
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h3.title") || dom.querySelector("h1");
    }

    extractAuthor(dom) {
        let items = [...dom.querySelectorAll("ul.info-meta li, div.info > div")];
        let authorRow = items.find(el => /^\s*Author:/i.test(el.textContent));
        if (authorRow) {
            let authorLink = authorRow.querySelector("a");
            let text = authorLink
                ? authorLink.textContent.trim()
                : authorRow.textContent.replace(/^\s*Author:\s*/i, "").trim();
            if (text && !/^unknown$/i.test(text)) {
                return text;
            }
        }
        return super.extractAuthor(dom);
    }

    extractSubject(dom) {
        let items = [...dom.querySelectorAll("ul.info-meta li, div.info > div")];
        let tags = [];
        for (let row of items) {
            if (/^\s*(Genre|Tag):/i.test(row.textContent)) {
                for (let a of row.querySelectorAll("a")) {
                    let text = a.textContent.trim();
                    if (text && !/^see more/i.test(text)) {
                        tags.push(text);
                    }
                }
            }
        }
        return [...new Set(tags)].join(", ");
    }

    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, "div.book");
    }

    getInformationEpubItemChildNodes(dom) {
        return [...dom.querySelectorAll("div.desc-text")];
    }
}
