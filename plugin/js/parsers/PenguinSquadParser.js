"use strict";

parserFactory.register("penguin-squad.com", () => new PenguinSquadParser());

class PenguinSquadParser extends Parser {
    constructor() {
        super();

        this.minimumThrottle = 3000;
    }

    async getChapterUrls(dom) {
        let chapters = findEmbeddedChapters(dom);
        if (!chapters || chapters.length === 0) {
            let freshDom = (await HttpClient.wrapFetch(dom.baseURI)).responseXML;
            chapters = findEmbeddedChapters(freshDom);
        }
        if (chapters && chapters.length > 0) {
            return createChapterUrls(chapters, dom.baseURI);
        }
        return extractChaptersFromDom(dom);
    }

    findContent(dom) {
        return dom.querySelector(".reader-content");
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1.text-xl, h1")
            || dom.querySelector("meta[property='og:title']")?.getAttribute("content");
    }

    extractAuthor(dom) {
        for (const script of dom.scripts) {
            const text = script.textContent || "";
            const match = text.match(/\\?"author\\?"\s*:\s*\\?"([^"\\]+)\\?"/);
            if (match) {
                return match[1].trim();
            }
        }
        return super.extractAuthor(dom);
    }

    extractDescription(dom) {
        return dom.querySelector("meta[property='og:description']")?.getAttribute("content")?.trim()
            || dom.querySelector("p.text-muted-foreground:nth-child(4)")?.textContent?.trim()
            || "";
    }

    findChapterTitle(dom) {
        return dom.querySelector("h1.font-bold, h1");
    }

    findCoverImageUrl(dom) {
        return dom.querySelector("meta[property='og:image']")?.getAttribute("content")
            || util.getFirstImgSrc(dom, ".space-y-5");
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(element, ".sr-only, script, style");
        for (const p of [...element.querySelectorAll("p")]) {
            if (!p.textContent.trim() && !p.querySelector("img")) {
                p.remove();
            }
        }
        super.removeUnwantedElementsFromContentElement(element);
    }
}

function findEmbeddedChapters(dom) {
    const scripts = dom.scripts ? [...dom.scripts] : [...dom.querySelectorAll("script")];
    const candidateScriptTexts = scripts
        .map((script) => script.textContent || "")
        .filter((scriptText) => scriptText.includes("chapters"))
        .filter((scriptText) => scriptText.includes("slug"));

    for (const scriptText of candidateScriptTexts) {
        const candidateDataTexts = [scriptText, ...decodeQuotedStrings(scriptText)];
        for (const dataText of candidateDataTexts) {
            try {
                const chapters = extractChapterList(dataText);
                if (Array.isArray(chapters) && chapters.length > 0 && chapters[0]?.slug) {
                    return chapters;
                }
            } catch {
                // continue searching other script chunks
            }
        }
    }
    return [];
}

function extractChaptersFromDom(dom) {
    const novelUrl = new URL(dom.baseURI);
    const basePath = novelUrl.pathname.replace(/\/$/, "");
    const links = [...dom.querySelectorAll(`a[href^="${basePath}/"]`)];
    const seen = new Set();
    const chapters = [];
    for (const a of links) {
        if (!a.href || seen.has(a.href)) {
            continue;
        }
        seen.add(a.href);
        const isLocked = Boolean(a.querySelector("svg.lucide-lock, [class*='lock']"));
        chapters.push({
            sourceUrl: a.href,
            title: a.textContent.trim(),
            isIncludeable: !isLocked,
        });
    }
    return chapters;
}

function decodeQuotedStrings(sourceText) {
    const decodedStrings = [];
    let stringStart = sourceText.indexOf("\"");
    while (stringStart !== -1) {
        const parsedString = readQuotedJsonValue(sourceText, stringStart);
        if (!parsedString) {
            break;
        }
        if (parsedString.value !== null) {
            decodedStrings.push(parsedString.value);
        }
        stringStart = sourceText.indexOf("\"", parsedString.endIndex);
    }
    return decodedStrings;
}

function readQuotedJsonValue(sourceText, startIndex) {
    for (let i = startIndex + 1; i < sourceText.length; i++) {
        if (sourceText[i] === "\\") {
            i++;
        } else if (sourceText[i] === "\"") {
            try {
                return {
                    value: JSON.parse(sourceText.slice(startIndex, i + 1)),
                    endIndex: i + 1,
                };
            } catch {
                return { value: null, endIndex: i + 1 };
            }
        }
    }

    return null;
}

function extractChapterList(dataText) {
    const arrayStart = findChapterArrayStart(dataText);
    if (arrayStart === -1) {
        return null;
    }

    const arrayEnd = findJsonArrayEnd(dataText, arrayStart);
    return JSON.parse(dataText.slice(arrayStart, arrayEnd));
}

function findChapterArrayStart(dataText) {
    const chapterProperty = "\"chapters\"";
    let chaptersPosition = dataText.indexOf(chapterProperty);
    while (chaptersPosition !== -1) {
        let arrayStart = chaptersPosition + chapterProperty.length;
        while (isJsonWhitespace(dataText[arrayStart])) {
            arrayStart++;
        }
        if (dataText[arrayStart] === ":") {
            arrayStart++;
            while (isJsonWhitespace(dataText[arrayStart])) {
                arrayStart++;
            }
            if (dataText[arrayStart] === "[") {
                return arrayStart;
            }
        }
        chaptersPosition = dataText.indexOf(
            chapterProperty,
            chaptersPosition + chapterProperty.length,
        );
    }
    return -1;
}

function findJsonArrayEnd(dataText, arrayStart) {
    let arrayDepth = 0;
    let insideString = false;
    let escaped = false;

    for (let i = arrayStart; i < dataText.length; i++) {
        const character = dataText[i];
        if (escaped) {
            escaped = false;
        } else if (insideString && character === "\\") {
            escaped = true;
        } else if (character === "\"") {
            insideString = !insideString;
        } else if (!insideString && character === "[") {
            arrayDepth++;
        } else if (!insideString && character === "]") {
            arrayDepth--;
            if (arrayDepth === 0) {
                return i + 1;
            }
        }
    }

    throw new Error("Could not find the end of Penguin Squad's chapter list.");
}

function isJsonWhitespace(character) {
    return (
        character === " " ||
        character === "\n" ||
        character === "\r" ||
        character === "\t"
    );
}

function createChapterUrls(chapters, pageUrl) {
    const novelUrl = new URL(pageUrl);
    while (novelUrl.pathname.endsWith("/")) {
        novelUrl.pathname = novelUrl.pathname.slice(0, -1);
    }
    novelUrl.pathname += "/";
    novelUrl.search = "";
    novelUrl.hash = "";

    return chapters
        .slice()
        .sort((a, b) => (a.chapter_number ?? 0) - (b.chapter_number ?? 0))
        .map((chapter) => ({
            sourceUrl: new URL(chapter.slug, novelUrl).href,
            title: chapter.title,
            isIncludeable: !chapter.premium,
        }));
}
