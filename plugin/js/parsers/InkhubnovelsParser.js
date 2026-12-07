// Ai generated + Gemini
"use strict";

parserFactory.register("inkhubnovels.xyz", () => new InkhubnovelsParser());

class InkhubnovelsParser extends MadaraParser { // eslint-disable-line no-unused-vars
    constructor() {
        super();
        this.minimumThrottle = 1000;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        // Novel pages AJAX-load only 4 chapters per page into #manga-chapters-holder,
        // whereas chapter pages embed the full chapter list in a single response.
        let sampleChapterLink = [...dom.querySelectorAll("#btn-read-last, #btn-read-first")]
            .find(a => {
                let href = a.getAttribute("href");
                return !util.isNullOrEmpty(href) && href !== "#";
            });
        if (sampleChapterLink != null) {
            let chapterDom = (await HttpClient.wrapFetch(sampleChapterLink.href)).responseXML;
            let chapters = InkhubnovelsParser.extractChaptersFromDom(chapterDom);
            if (chapters.length > 0) {
                return chapters;
            }
        }

        // If already on a chapter page (or non-paginated list), use the embedded list
        if (dom.querySelector(".pagination") == null) {
            let chapters = InkhubnovelsParser.extractChaptersFromDom(dom);
            if (chapters.length > 0) {
                return chapters;
            }
        }

        // Fallback to paginated Madara AJAX chapter endpoint
        return this.fetchChaptersFromAjax(dom, chapterUrlsUI);
    }

    async fetchChaptersFromAjax(dom, chapterUrlsUI) {
        let baseUrl = dom.baseURI.split("?")[0].replace(/\/+$/, "");
        let ajaxUrl = `${baseUrl}/ajax/chapters/`;
        let fetchOptions = {
            method: "POST",
            headers: {
                "X-Requested-With": "XMLHttpRequest"
            }
        };

        let firstPageDom = (await HttpClient.wrapFetch(ajaxUrl, { fetchOptions })).responseXML;
        let allChapters = InkhubnovelsParser.extractChaptersFromDom(firstPageDom, false);
        chapterUrlsUI?.showTocProgress(allChapters);

        let pageNumbers = [...firstPageDom.querySelectorAll(".pagination a[data-page]")]
            .map(a => parseInt(a.getAttribute("data-page"), 10))
            .filter(n => !isNaN(n));
        let maxPage = pageNumbers.length > 0 ? Math.max(...pageNumbers) : 1;

        for (let page = 2; page <= maxPage; ++page) {
            await util.sleep(this.minimumThrottle);
            let pageDom = (await HttpClient.wrapFetch(`${ajaxUrl}?t=${page}`, { fetchOptions })).responseXML;
            let partial = InkhubnovelsParser.extractChaptersFromDom(pageDom, false);
            allChapters.push(...partial);
            chapterUrlsUI?.showTocProgress(partial);
        }

        return allChapters.reverse();
    }

    static extractChaptersFromDom(dom, shouldReverse = true) {
        let chapters = [...dom.querySelectorAll("li.wp-manga-chapter")]
            .map(li => {
                let a = li.querySelector("a");
                let rawHref = a?.getAttribute("href");
                if (a == null || util.isNullOrEmpty(rawHref) || rawHref === "#") {
                    return null;
                }
                let chapter = util.hyperLinkToChapter(a);
                chapter.isIncludeable = !li.classList.contains("premium-block");
                return chapter;
            })
            .filter(Boolean);
        return shouldReverse ? chapters.reverse() : chapters;
    }

    extractTitleImpl(dom) {
        return dom.querySelector(".manga-title h2, .post-title h1");
    }

    extractAuthor(dom) {
        let authorLabel = dom.querySelector(".manga-author a, div.author-content a");
        if (authorLabel == null) {
            return super.extractAuthor(dom);
        }
        return authorLabel.textContent.replace(/^Author:\s*/i, "").trim();
    }

    extractDescription(dom) {
        let paragraphs = [...dom.querySelectorAll("div.excerpt-content > p")]
            .map(p => p.textContent.trim())
            .filter(Boolean);
        if (paragraphs.length > 0) {
            return paragraphs.join("\n");
        }
        return super.extractDescription(dom);
    }

    getInformationEpubItemChildNodes(dom) {
        let nodes = [...dom.querySelectorAll("div.excerpt-content > p")];
        return nodes.length > 0 ? nodes : super.getInformationEpubItemChildNodes(dom);
    }

    findChapterTitle(dom) {
        return dom.querySelector("li.wp-manga-chapter.reading a, h3.chapter-name, ol.breadcrumb li.active")
            ?.textContent?.trim() ?? null;
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(
            element,
            ".ink-quest-board, .isl-support-box, .idb-box, div.code-block, div.addtoany_share_save_container"
        );
        super.removeUnwantedElementsFromContentElement(element);
    }
}
