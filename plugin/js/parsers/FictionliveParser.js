// Ai generated + Gemini
"use strict";

parserFactory.register("fiction.live", () => new FictionliveParser());

class FictionliveParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
        this.storyData = null;
        this.chapterTitles = new Map();
        this.specialBookmarkIds = new Set();
    }

    extractStoryId(urlString) {
        let url = new URL(urlString);
        let segments = url.pathname.split("/").filter(Boolean);
        // Expected formats:
        // /stories/<slug>/<storyId>[/<chapterSlug>/<chapterId>]
        // /books/<slug>/<storyId>[/...]
        // /stories/<storyId>
        if (segments.length >= 3) {
            return segments[2];
        }
        if (segments.length === 2) {
            return segments[1];
        }
        throw new Error(`Could not extract story ID from URL: ${urlString}`);
    }

    async loadEpubMetaInfo(dom) {
        let storyId = this.extractStoryId(dom.baseURI);
        let apiUrl = `https://fiction.live/api/node/${encodeURIComponent(storyId)}`;
        this.storyData = (await HttpClient.fetchJson(apiUrl)).json;
    }

    async getChapterUrls(dom) {
        if (!this.storyData) {
            await this.loadEpubMetaInfo(dom);
        }
        let storyId = this.storyData._id;
        let bookmarks = this.storyData.bm ?? [];
        let normalBookmarks = bookmarks
            .filter(bm => !bm.title?.startsWith("#special"))
            .sort((a, b) => a.ct - b.ct);
        let specialBookmarks = bookmarks
            .filter(bm => bm.title?.startsWith("#special"));

        const MAX_TIMESTAMP = 9999999999999998;
        let chapters = [];
        this.chapterTitles.clear();
        this.specialBookmarkIds = new Set(
            specialBookmarks.map(bm => bm.id).filter(Boolean)
        );

        let addChapter = (sourceUrl, title) => {
            this.chapterTitles.set(sourceUrl, title);
            chapters.push({ sourceUrl, title });
        };

        if (normalBookmarks.length === 0) {
            addChapter(
                `https://fiction.live/api/anonkun/chapters/${storyId}/0/${MAX_TIMESTAMP}`,
                this.storyData.t || "Chapter 1"
            );
        } else {
            if (!normalBookmarks[0].isFirst && normalBookmarks[0].ct > 0) {
                addChapter(
                    `https://fiction.live/api/anonkun/chapters/${storyId}/0/${normalBookmarks[0].ct - 1}`,
                    "Home"
                );
            }
            for (let i = 0; i < normalBookmarks.length; i++) {
                let bm = normalBookmarks[i];
                let start = (i === 0 && bm.isFirst) ? 0 : bm.ct;
                let end = (i + 1 < normalBookmarks.length)
                    ? (normalBookmarks[i + 1].ct - 1)
                    : MAX_TIMESTAMP;
                let title = bm.title?.trim() || `Chapter ${i + 1}`;
                addChapter(
                    `https://fiction.live/api/anonkun/chapters/${storyId}/${start}/${end}`,
                    title
                );
            }
        }

        for (let bm of specialBookmarks) {
            let title = bm.title.replace(/^#special\s*/i, "").trim() || "Appendix";
            addChapter(
                `https://fiction.live/api/anonkun/appendixChapter/${storyId}/${bm.id}`,
                title
            );
        }

        return chapters;
    }

    async fetchChapter(url) {
        let chunks = (await HttpClient.fetchJson(url)).json;
        if (!Array.isArray(chunks)) {
            chunks = chunks ? [chunks] : [];
        }
        chunks.sort((a, b) => (a.ct ?? 0) - (b.ct ?? 0));
        return this.buildChapter(chunks, url);
    }

    isAppendixChunk(chunk) {
        return Boolean(
            chunk?.t?.startsWith("#special")
            || (chunk?._id && this.specialBookmarkIds.has(chunk._id))
        );
    }

    normalizeImageUrl(url) {
        if (!url || typeof url !== "string") {
            return url;
        }
        return url.replace(
            /^https?:\/\/cdn[0-5]\.fiction\.live\/(?:file\/fictionlive\/)?/i,
            "https://cdn6.fiction.live/file/fictionlive/"
        );
    }

    fixImageUrlsInElement(root) {
        for (let img of root.querySelectorAll("img[src]")) {
            let src = img.getAttribute("src");
            let fixed = this.normalizeImageUrl(src);
            if (fixed !== src) {
                img.setAttribute("src", fixed);
            }
        }
    }

    buildChapter(chunks, url) {
        let newDoc = Parser.makeEmptyDocForContent(url);
        let chapterTitle = this.chapterTitles.get(url);
        if (chapterTitle) {
            let heading = newDoc.dom.createElement("h1");
            heading.textContent = chapterTitle;
            newDoc.content.appendChild(heading);
        }

        let isAppendix = url.includes("/appendixChapter/");
        for (let chunk of chunks) {
            if (!isAppendix && this.isAppendixChunk(chunk)) {
                continue;
            }
            if (chunk.nt === "chapter" && chunk.b) {
                let sanitized = util.sanitize(chunk.b);
                this.fixImageUrlsInElement(sanitized.body);
                util.moveChildElements(sanitized.body, newDoc.content);
            } else if (chunk.nt === "choice") {
                this.appendChoiceBlock(newDoc, chunk);
            } else if (chunk.nt === "readerPost") {
                this.appendReaderPostsBlock(newDoc, chunk);
            }
        }
        return newDoc.dom;
    }

    appendChoiceBlock(newDoc, chunk) {
        let choices = chunk.choices ?? [];
        if (!chunk.b && choices.length === 0) {
            return;
        }
        let box = newDoc.dom.createElement("div");
        box.className = "fl-choice-box";

        let header = newDoc.dom.createElement("div");
        header.className = "fl-choice-header";
        header.textContent = chunk.b ? chunk.b : "Vote";
        box.appendChild(header);

        if (choices.length > 0) {
            let voteCounts = new Array(choices.length).fill(0);
            for (let voterChoices of Object.values(chunk.votes ?? {})) {
                let list = Array.isArray(voterChoices) ? voterChoices : [voterChoices];
                for (let idx of list) {
                    if (Number.isInteger(idx) && idx >= 0 && idx < voteCounts.length) {
                        voteCounts[idx]++;
                    }
                }
            }
            let xOutSet = new Set((chunk.xOut ?? []).map(String));
            let maxVotes = 0;
            for (let i = 0; i < voteCounts.length; i++) {
                if (!xOutSet.has(String(i)) && voteCounts[i] > maxVotes) {
                    maxVotes = voteCounts[i];
                }
            }

            let entries = choices.map((choiceText, idx) => ({
                choiceText,
                idx,
                count: voteCounts[idx],
                isXOut: xOutSet.has(String(idx))
            }));
            entries.sort((a, b) => {
                if (a.isXOut !== b.isXOut) {
                    return a.isXOut ? 1 : -1;
                }
                if (b.count !== a.count) {
                    return b.count - a.count;
                }
                return a.idx - b.idx;
            });

            let ul = newDoc.dom.createElement("ul");
            ul.className = "fl-choice-list";
            entries.forEach(({ choiceText, count, isXOut }) => {
                let li = newDoc.dom.createElement("li");
                let isWinner = !isXOut && maxVotes > 0 && count === maxVotes;
                li.className = "fl-choice-item"
                    + (isWinner ? " fl-choice-winner" : "")
                    + (isXOut ? " fl-choice-xout" : "");

                let textSpan = newDoc.dom.createElement("span");
                textSpan.className = "fl-choice-text";
                if (isXOut) {
                    let del = newDoc.dom.createElement("del");
                    del.textContent = choiceText;
                    textSpan.appendChild(del);
                } else {
                    textSpan.textContent = choiceText;
                }
                li.appendChild(textSpan);

                let voteSpan = newDoc.dom.createElement("span");
                voteSpan.className = "fl-choice-votes";
                voteSpan.textContent = count === 1 ? " (1 vote)" : ` (${count} votes)`;
                li.appendChild(voteSpan);

                ul.appendChild(li);
            });
            box.appendChild(ul);
        }

        newDoc.content.appendChild(box);
    }

    appendReaderPostsBlock(newDoc, chunk) {
        let diceMap = (chunk.dice && typeof chunk.dice === "object") ? chunk.dice : {};
        let votesMap = (chunk.votes && typeof chunk.votes === "object") ? chunk.votes : {};
        let userIds = [...new Set([...Object.keys(diceMap), ...Object.keys(votesMap)])];

        if (!chunk.b && userIds.length === 0) {
            return;
        }

        let box = newDoc.dom.createElement("div");
        box.className = "fl-reader-posts";

        let header = newDoc.dom.createElement("div");
        header.className = "fl-reader-posts-header";
        header.textContent = "Reader Posts";
        box.appendChild(header);

        if (chunk.b) {
            let promptDiv = newDoc.dom.createElement("div");
            promptDiv.className = "fl-reader-posts-prompt";
            let sanitizedPrompt = util.sanitize(chunk.b);
            this.fixImageUrlsInElement(sanitizedPrompt.body);
            util.moveChildElements(sanitizedPrompt.body, promptDiv);
            box.appendChild(promptDiv);
        }

        for (let uid of userIds) {
            let diceHtml = diceMap[uid];
            let postVal = votesMap[uid];
            let postText = (typeof postVal === "string") ? postVal.trim() : "";
            if (!diceHtml && !postText) {
                continue;
            }

            let postCard = newDoc.dom.createElement("div");
            postCard.className = "fl-reader-post";

            if (diceHtml) {
                let diceDiv = newDoc.dom.createElement("div");
                diceDiv.className = "fl-dice-roll";
                let sanitizedDice = util.sanitize(String(diceHtml));
                util.moveChildElements(sanitizedDice.body, diceDiv);
                postCard.appendChild(diceDiv);
            }

            if (postText) {
                let bodyDiv = newDoc.dom.createElement("div");
                bodyDiv.className = "fl-post-body";
                let sanitizedPost = util.sanitize(postText);
                this.fixImageUrlsInElement(sanitizedPost.body);
                util.moveChildElements(sanitizedPost.body, bodyDiv);
                postCard.appendChild(bodyDiv);
            }

            box.appendChild(postCard);
        }

        newDoc.content.appendChild(box);
    }

    customRawDomToContentStep(chapter, content) {
        const styleMap = [
            [".fl-choice-box", "margin: 1.2em 0; padding: 0.75em 1em; border: 1px solid #888; border-left: 4px solid #3b82f6; border-radius: 4px;"],
            [".fl-reader-posts", "margin: 1.2em 0; padding: 0.75em 1em; border: 1px solid #888; border-left: 4px solid #10b981; border-radius: 4px;"],
            [".fl-choice-header, .fl-reader-posts-header", "font-weight: bold; font-size: 0.95em; text-transform: uppercase; letter-spacing: 0.04em; padding-bottom: 0.4em; margin-bottom: 0.6em; border-bottom: 1px solid #888;"],
            [".fl-choice-list", "list-style: none; margin: 0; padding: 0;"],
            [".fl-choice-item", "padding: 0.35em 0.5em; margin: 0.25em 0; border-bottom: 1px dotted #aaa;"],
            [".fl-choice-winner", "padding: 0.35em 0.5em 0.35em 0.6em; margin: 0.25em 0; border-bottom: 1px dotted #aaa; border-left: 3px solid #3b82f6; font-weight: bold;"],
            [".fl-choice-xout", "padding: 0.35em 0.5em; margin: 0.25em 0; border-bottom: 1px dotted #aaa; opacity: 0.65;"],
            [".fl-choice-votes", "font-size: 0.85em; font-weight: normal; opacity: 0.8;"],
            [".fl-reader-posts-prompt", "font-style: italic; margin-bottom: 0.6em;"],
            [".fl-reader-post", "padding: 0.45em 0.6em; margin: 0.4em 0; border-top: 1px solid #aaa;"],
            [".fl-dice-roll", "font-family: monospace; font-size: 0.9em; padding: 0.35em 0.5em; margin: 0.25em 0; border-left: 3px solid #f59e0b;"],
            [".fl-post-body", "margin-top: 0.25em;"]
        ];
        for (let [selector, css] of styleMap) {
            for (let el of content.querySelectorAll(selector)) {
                el.setAttribute("style", css);
            }
        }
        for (let list of content.querySelectorAll(".fl-choice-list")) {
            let lastItem = list.lastElementChild;
            if (lastItem) {
                let s = lastItem.getAttribute("style") || "";
                lastItem.setAttribute("style", s.replace(/border-bottom:[^;]+;?/g, ""));
            }
        }
        for (let box of content.querySelectorAll(".fl-reader-posts")) {
            let firstPost = box.querySelector(".fl-reader-post");
            if (firstPost) {
                let s = firstPost.getAttribute("style") || "";
                firstPost.setAttribute("style", s.replace(/border-top:[^;]+;?/g, ""));
            }
        }
    }

    findContent(dom) {
        return Parser.findConstructedContent(dom);
    }

    extractTitleImpl(dom) {
        return this.storyData?.t || super.extractTitleImpl(dom);
    }

    extractAuthor(dom) {
        let authors = (this.storyData?.u ?? [])
            .map(user => user.n?.trim())
            .filter(Boolean);
        return authors.length > 0 ? authors.join(", ") : super.extractAuthor(dom);
    }

    extractSubject() {
        return (this.storyData?.ta ?? [])
            .map(tag => tag.trim())
            .filter(Boolean)
            .join(", ");
    }

    extractDescription() {
        let desc = this.storyData?.b || this.storyData?.d || "";
        if (!desc) {
            return "";
        }
        return util.sanitize(desc).body.textContent.trim();
    }

    findCoverImageUrl() {
        let images = this.storyData?.i;
        return (Array.isArray(images) && images.length > 0) ? this.normalizeImageUrl(images[0]) : null;
    }
}
