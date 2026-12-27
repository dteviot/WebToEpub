// Ai generated + Gemini
"use strict";

parserFactory.register("dpasw.com", () => new DpaswParser());

class DpaswParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
    }

    async getChapterUrls(dom) {
        let links = [...dom.querySelectorAll(".book-chapters li a")];
        if (links.length === 0) {
            let chaptersDom = (await HttpClient.wrapFetch("https://dpasw.com/chapters")).responseXML;
            links = [...chaptersDom.querySelectorAll(".book-chapters li a")];
        }
        return links.map(a => util.hyperLinkToChapter(a));
    }

    findContent(dom) {
        return dom.querySelector("#chapterContainer");
    }

    findChapterTitle(dom) {
        return dom.querySelector("h3.first-chapter-heading, h3");
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1.hero-title")
            || "Dodging Prison & Stealing Witches";
    }

    extractAuthor() {
        return "LeadVonE";
    }

    extractDescription(dom) {
        return dom.querySelector("meta[name='description']")?.getAttribute("content")?.trim() || "";
    }
}
