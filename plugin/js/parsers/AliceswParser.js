"use strict";

parserFactory.register("alicesw.com", () => new AliceswParser());

class AliceswParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 5000;
        this.tabLoader = new ChapterTabLoader();
    }

    async getChapterUrls(dom) {
        let scripts = dom.querySelectorAll("script");

        let bookId = null;

        for (let script of scripts) {
            let match = script.textContent.match(/"bookId\\":(\d+)/);

            if (match) {
                bookId = Number(match[1]);
                break;
            }
        }

        let options = {
            method: "GET",
            credentials: "include",
            headers: {
                "Accept": "application/json, text/javascript, */*; q=0.01",
                "Content-Type": "application/json; charset=utf-8"
            }
        };

        let chapterJson = (await HttpClient.fetchJson(`https://www.alicesw.com/api/v1/books/${bookId}/chapters?zh=hans`, options)).json;

        let chapterUrls = chapterJson.data.map((chapter) => {
            return {
                sourceUrl: `https://www.alicesw.com/read/${chapter.chapter_no}`,
                title: chapter.title,
                isIncludeable: chapter.is_free || chapter.is_unlocked 
            };
        });

        return chapterUrls;
    }

    async fetchChapter(url) {
        let htmlSelector = ".ChapterContent_content__tKggX";

        let document = await this.tabLoader.openChapterInTab(new URL(url), {
            timeoutMs: 30000,
            makeTabActive: false,
            customCaptureScript: {
                script: this.waitForChapterHtml,
                args: {
                    selector: htmlSelector
                },
            },
        });

        let chapterHtml = document.querySelector(htmlSelector).innerHTML;

        return this.buildChapter(chapterHtml, url);
    }

    buildChapter(chapterHtml, url) {
        let newDoc = Parser.makeEmptyDocForContent(url);

        util.moveChildElements(util.sanitize(chapterHtml).body, newDoc.content);

        return newDoc.dom;
    }

    waitForChapterHtml = ({ selector }) => {
        return new Promise((resolve) => {
            const observer = new MutationObserver(checkContent);

            observer.observe(document.documentElement, {
                childList: true,
                subtree: true,
                characterData: true,
                attributes: true,
                attributeFilter: ["class"],
            });

            checkContent();

            function checkContent() {
                const content = document.querySelector(selector);
                if (!content?.textContent.trim()) {
                    return;
                }

                const html = content.outerHTML;

                observer.disconnect();
                resolve(html);
            }
        });
    };

    extractSubject(dom) {
        let genres = [...dom.querySelectorAll("div.page_credit__avvAu:nth-child(2) > a.page_metaLink__NZfbh > span")];
        let tags = [...dom.querySelectorAll(".page_tags__y3hQM > div:nth-child(1) > a")];
        return [...genres, ...tags].map(e => e.textContent).join(", ");
    }

    findContent(dom) {
        return Parser.findConstructedContent(dom);
    }

    findChapterTitle(dom) {
        return dom.querySelector(".page_chapterHead__POtGM > h2");
    }

    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, ".book-cover");
    }

    extractTitleImpl(dom) {
        return dom.querySelector(".page_title__4Sgj6");
    }

    extractAuthor(dom) {
        let authorLabel = dom.querySelector("div.page_credit__avvAu:nth-child(1) > a.page_metaLink__NZfbh > span");
        return authorLabel?.textContent ?? super.extractAuthor(dom);
    }

    extractDescription(dom) {
        return dom.querySelector(".page_summary__rvrcK").textContent.trim();
    }
}