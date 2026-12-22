// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("peachtea.agency", () => new PeachteaParser());

class PeachteaParser extends Parser {
    static BASE_URL = "https://peachtea.agency";

    constructor() {
        super();
        this.minimumThrottle = 10000;
        this.bookData = null;
        this.bookDecryptConfig = null;
        this.accessToken = null;
        this.refreshToken = null;
        this.chapterActionId = null;
    }

    extractBookId(urlString) {
        let match = (urlString || "").match(/\/books\/(\d+)/);
        return match ? match[1] : null;
    }

    extractChapterParams(urlString) {
        let match = (urlString || "").match(/\/books\/(\d+)\/([^/?#]+)/);
        return match ? { bookId: match[1], uid: match[2] } : null;
    }

    async setupHeaders(referer) {
        await HttpClient.setDeclarativeNetRequestRules([
            {
                id: 1,
                priority: 1,
                action: {
                    type: "modifyHeaders",
                    requestHeaders: [
                        { header: "origin", operation: "set", value: PeachteaParser.BASE_URL },
                        { header: "referer", operation: "set", value: referer || `${PeachteaParser.BASE_URL}/` },
                        { header: "sec-fetch-site", operation: "set", value: "same-origin" },
                        { header: "sec-fetch-mode", operation: "set", value: "cors" },
                        { header: "sec-fetch-dest", operation: "set", value: "empty" }
                    ]
                },
                condition: {
                    urlFilter: "*://peachtea.agency/*",
                    resourceTypes: ["xmlhttprequest"]
                }
            }
        ]);
    }

    static hexToBytes(hex) {
        if (typeof hex !== "string" || hex.length % 2 !== 0) {
            return null;
        }
        let bytes = new Uint8Array(hex.length / 2);
        for (let i = 0; i < bytes.length; i++) {
            bytes[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16);
        }
        return bytes;
    }

    static extractChunkPathsFromHtml(html) {
        let matches = [...(html || "").matchAll(/\/_next\/static\/chunks\/[A-Za-z0-9_-]+\.js/g)]
            .map(m => m[0]);
        return [...new Set(matches)];
    }

    static extractChunkPathsFromDom(dom) {
        let paths = new Set();
        for (let el of dom.querySelectorAll("script[src*='/_next/static/chunks/'], link[href*='/_next/static/chunks/']")) {
            let raw = el.getAttribute("src") || el.getAttribute("href") || "";
            let match = raw.match(/\/_next\/static\/chunks\/[A-Za-z0-9_-]+\.js/);
            if (match) {
                paths.add(match[0]);
            }
        }
        return [...paths];
    }

    static parseBookDecryptConfigFromJs(js) {
        if (!js || !js.includes("pbkdf2Sync") || !js.includes("createDecipheriv")) {
            return null;
        }
        let secretMatch = js.match(/function\([^,]+,\s*[A-Za-z0-9_$]+=["']([^"']+)["']\)[^}]*pbkdf2Sync/)
            || js.match(/["']([A-Za-z0-9_-]{16,64})["'][^;]{0,200}pbkdf2Sync/);
        if (!secretMatch) {
            return null;
        }
        let saltMatch = js.match(/pbkdf2Sync\([^,]+,\s*["']([^"']+)["']/);
        return {
            secret: secretMatch[1],
            salt: saltMatch ? saltMatch[1] : "salt"
        };
    }

    async discoverBookDecryptConfig(chunkPaths) {
        if (this.bookDecryptConfig) {
            return this.bookDecryptConfig;
        }
        const batchSize = 6;
        for (let i = 0; i < chunkPaths.length; i += batchSize) {
            let batch = chunkPaths.slice(i, i + batchSize);
            let texts = await Promise.all(
                batch.map(p => HttpClient.fetchText(`${PeachteaParser.BASE_URL}${p}`).catch(() => ""))
            );
            for (let js of texts) {
                let cfg = PeachteaParser.parseBookDecryptConfigFromJs(js);
                if (cfg) {
                    this.bookDecryptConfig = cfg;
                    return cfg;
                }
            }
        }
        throw new Error("Could not dynamically discover book decryption secret from peachtea.agency scripts.");
    }

    static async decryptBookPayload(ivHex, contentHex, decryptConfig) {
        let iv = PeachteaParser.hexToBytes(ivHex);
        let ciphertext = PeachteaParser.hexToBytes(contentHex);
        if (!iv || !ciphertext || !decryptConfig?.secret) {
            throw new Error("Invalid encrypted book payload.");
        }
        let encoder = new TextEncoder();
        let keyMaterial = await crypto.subtle.importKey(
            "raw",
            encoder.encode(decryptConfig.secret),
            "PBKDF2",
            false,
            ["deriveKey"]
        );
        let aesKey = await crypto.subtle.deriveKey(
            {
                name: "PBKDF2",
                salt: encoder.encode(decryptConfig.salt || "salt"),
                iterations: 1000,
                hash: "SHA-512"
            },
            keyMaterial,
            { name: "AES-CBC", length: 256 },
            false,
            ["decrypt"]
        );
        let plainBuffer = await crypto.subtle.decrypt(
            { name: "AES-CBC", iv },
            aesKey,
            ciphertext
        );
        return JSON.parse(new TextDecoder("utf-8").decode(plainBuffer));
    }

    static async decryptChapterContent(encrypted, keyHex) {
        if (!encrypted || !encrypted.iv || !encrypted.content || !keyHex) {
            return null;
        }
        let keyBytes = PeachteaParser.hexToBytes(keyHex);
        let ivBytes = PeachteaParser.hexToBytes(encrypted.iv);
        let contentBytes = PeachteaParser.hexToBytes(encrypted.content);
        if (!keyBytes || keyBytes.length !== 32 || !ivBytes || ivBytes.length !== 12 || !contentBytes) {
            return null;
        }
        let aesKey = await crypto.subtle.importKey(
            "raw",
            keyBytes,
            { name: "AES-GCM" },
            false,
            ["decrypt"]
        );
        let plainBuffer = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: ivBytes },
            aesKey,
            contentBytes
        );
        return new TextDecoder("utf-8").decode(plainBuffer);
    }

    static extractRscStreamFromHtml(html) {
        let chunks = [];
        let regex = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g;
        let match;
        while ((match = regex.exec(html)) !== null) {
            try {
                chunks.push(JSON.parse(`"${match[1]}"`));
            } catch {
                // Ignore malformed RSC push chunk
            }
        }
        return chunks.join("");
    }

    static resolveRscTextChunk(stream, refId) {
        let re = new RegExp(`(?:^|\\n)${refId}:T([0-9a-f]+),`);
        let match = stream.match(re);
        if (!match) {
            return null;
        }
        let byteLen = parseInt(match[1], 16);
        let start = match.index + match[0].length;
        return stream.slice(start, start + byteLen);
    }

    static extractEncryptedBookPayloadFromHtml(html) {
        let stream = PeachteaParser.extractRscStreamFromHtml(html);
        if (!stream) {
            return null;
        }
        let match = stream.match(/"encryptedData":\{"iv":"([0-9a-f]+)","content":"(?:\$([0-9a-f]+)|([0-9a-f]+))"\}/);
        if (!match) {
            return null;
        }
        let ivHex = match[1];
        let contentHex = match[3] || PeachteaParser.resolveRscTextChunk(stream, match[2]);
        if (!contentHex) {
            return null;
        }
        return { ivHex, contentHex };
    }

    async extractBookDataFromHtml(html, extraChunkPaths = []) {
        let encrypted = PeachteaParser.extractEncryptedBookPayloadFromHtml(html);
        if (!encrypted) {
            return null;
        }
        let chunkPaths = [...new Set([...extraChunkPaths, ...PeachteaParser.extractChunkPathsFromHtml(html)])];
        let decryptConfig = await this.discoverBookDecryptConfig(chunkPaths);
        return PeachteaParser.decryptBookPayload(encrypted.ivHex, encrypted.contentHex, decryptConfig);
    }

    async extractBookDataFromDom(dom) {
        let scripts = [...dom.querySelectorAll("script")]
            .map(s => s.textContent || "")
            .filter(t => t.includes("__next_f.push"))
            .join("\n");
        if (!scripts) {
            return null;
        }
        let chunkPaths = PeachteaParser.extractChunkPathsFromDom(dom);
        return this.extractBookDataFromHtml(scripts, chunkPaths);
    }

    async loadBookData(dom) {
        let bookId = this.extractBookId(dom.baseURI);
        if (!bookId) {
            throw new Error(`Could not extract book ID from URL: ${dom.baseURI}`);
        }
        if (this.bookData && String(this.bookData.book?.id) === bookId) {
            return this.bookData;
        }
        let data = await this.extractBookDataFromDom(dom);
        if (!data || String(data.book?.id) !== bookId) {
            let bookUrl = `${PeachteaParser.BASE_URL}/books/${bookId}`;
            let html = await HttpClient.fetchText(bookUrl);
            data = await this.extractBookDataFromHtml(html);
        }
        if (!data || !data.book) {
            throw new Error(`Could not load book data for book ID ${bookId}.`);
        }
        this.bookData = data;
        return data;
    }

    async loadEpubMetaInfo(dom) {
        await this.loadBookData(dom);
    }

    async getChapterUrls(dom) {
        let data = await this.loadBookData(dom);
        let book = data.book;
        let rawChapters = Array.isArray(data.allChapters) ? data.allChapters : [];
        let isLicensed = book.isLicensed === 1 || book.isLicensed === true;
        let freeChapters = Number(book.freeChapters ?? 0);

        let chapters = [];
        for (let i = 0; i < rawChapters.length; i++) {
            let chapter = rawChapters[i];
            let next = rawChapters[i + 1];
            // Skip duplicate honeypot twin entries with the same chapter_number
            if (next && chapter && next.chapter_number === chapter.chapter_number) {
                continue;
            }
            if (!chapter || !chapter.uid) {
                continue;
            }
            let isPublished = chapter.published === 1 || chapter.published === true;
            let isPublic = isPublished && (!isLicensed || Number(chapter.chapter_number) <= freeChapters);
            let title = (chapter.cosmeticTitle || chapter.title || `Chapter ${chapter.chapter_number}`).trim();
            chapters.push({
                sourceUrl: `${PeachteaParser.BASE_URL}/books/${book.id}/${chapter.uid}`,
                title,
                isIncludeable: isPublic
            });
        }
        return chapters;
    }

    static isTokenExpired(token) {
        if (!token) {
            return true;
        }
        let payloadPart = token.split(".")[1];
        if (!payloadPart) {
            return true;
        }
        try {
            let base64 = payloadPart.replace(/-/g, "+").replace(/_/g, "/");
            let padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
            let payload = JSON.parse(atob(padded));
            if (!payload || typeof payload !== "object") {
                return true;
            }
            return typeof payload.exp === "number" && Date.now() >= payload.exp * 1000 - 5000;
        } catch {
            return true;
        }
    }

    async getValidToken(referer) {
        if (this.accessToken && !PeachteaParser.isTokenExpired(this.accessToken)) {
            return this.accessToken;
        }
        await this.setupHeaders(referer);
        if (this.refreshToken) {
            try {
                let refreshed = (await HttpClient.fetchJson(`${PeachteaParser.BASE_URL}/api/auth/refresh`, {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ refreshToken: this.refreshToken })
                })).json;
                if (typeof refreshed?.access_token === "string") {
                    this.accessToken = refreshed.access_token;
                    if (refreshed.refresh_token) {
                        this.refreshToken = refreshed.refresh_token;
                    }
                    return this.accessToken;
                }
            } catch {
                // Fall back to requesting a fresh anonymous token
            }
        }
        let authData = (await HttpClient.fetchJson(`${PeachteaParser.BASE_URL}/api/auth/anonymous`, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" }
        })).json;
        if (typeof authData?.access_token !== "string") {
            let msg = authData?.body?.message || authData?.body?.title || "Failed to obtain anonymous token.";
            throw new Error(`Peach Tea Agency auth error: ${msg}`);
        }
        this.accessToken = authData.access_token;
        this.refreshToken = authData.refresh_token || null;
        return this.accessToken;
    }

    async discoverChapterActionId(chapterUrl) {
        let html = await HttpClient.fetchText(chapterUrl);
        let uniqueChunks = PeachteaParser.extractChunkPathsFromHtml(html);
        const batchSize = 6;
        for (let i = 0; i < uniqueChunks.length; i += batchSize) {
            let batch = uniqueChunks.slice(i, i + batchSize);
            let texts = await Promise.all(
                batch.map(p => HttpClient.fetchText(`${PeachteaParser.BASE_URL}${p}`).catch(() => ""))
            );
            for (let js of texts) {
                if (!js.includes("/view") || !js.includes("createServerReference")) {
                    continue;
                }
                let match = js.match(/createServerReference\)\("([0-9a-f]{32,64})",[^,]+,void 0,[^,]+,"default"\)/);
                if (match) {
                    this.chapterActionId = match[1];
                    return this.chapterActionId;
                }
            }
        }
        throw new Error(`Could not dynamically discover chapter server action ID from ${chapterUrl}.`);
    }

    static parseFlightResponse(text) {
        let payload = null;
        let textChunks = new Map();
        let pos = 0;
        while (pos < text.length) {
            let lineEnd = text.indexOf("\n", pos);
            if (lineEnd === -1) {
                lineEnd = text.length;
            }
            let colonIdx = text.indexOf(":", pos);
            if (colonIdx === -1 || colonIdx > lineEnd) {
                pos = lineEnd + 1;
                continue;
            }
            let id = text.slice(pos, colonIdx);
            if (text[colonIdx + 1] === "T") {
                let commaIdx = text.indexOf(",", colonIdx + 2);
                if (commaIdx !== -1 && commaIdx < lineEnd) {
                    let len = parseInt(text.slice(colonIdx + 2, commaIdx), 16);
                    if (!Number.isNaN(len)) {
                        let start = commaIdx + 1;
                        textChunks.set(id, text.slice(start, start + len));
                        pos = start + len;
                        if (text[pos] === "\n") {
                            pos += 1;
                        }
                        continue;
                    }
                }
            }
            let raw = text.slice(colonIdx + 1, lineEnd);
            if (id === "1") {
                try {
                    payload = JSON.parse(raw);
                } catch {
                    // Ignore non-JSON lines
                }
            }
            pos = lineEnd + 1;
        }
        if (payload?.result?.data?.content && typeof payload.result.data.content.content === "string") {
            let contentVal = payload.result.data.content.content;
            if (contentVal.startsWith("$")) {
                let ref = textChunks.get(contentVal.slice(1));
                if (ref != null) {
                    payload.result.data.content.content = ref;
                }
            }
        }
        return payload;
    }

    isCustom200Error(response) {
        if (typeof response !== "string") {
            return false;
        }
        let payload = PeachteaParser.parseFlightResponse(response);
        return payload?.result?.status === 429
            || payload?.result?.body?.status === 429;
    }

    setCustom200ErrorResponse(url, wrapOptions) {
        return {
            url,
            wrapOptions,
            response: {
                url,
                status: 429
            }
        };
    }

    async fetchChapterAction(url, bookId, uid, token, allowRediscover = true) {
        if (!this.chapterActionId) {
            await this.discoverChapterActionId(url);
        }
        let actionResponse = await HttpClient.fetchText(url, {
            method: "POST",
            credentials: "include",
            headers: {
                "Accept": "text/x-component",
                "Content-Type": "text/plain;charset=UTF-8",
                "Next-Action": this.chapterActionId
            },
            body: JSON.stringify([bookId, uid, token]),
            parser: this
        });

        let payload = PeachteaParser.parseFlightResponse(actionResponse);
        if (!payload && allowRediscover) {
            let prevId = this.chapterActionId;
            await this.discoverChapterActionId(url);
            if (this.chapterActionId !== prevId) {
                return this.fetchChapterAction(url, bookId, uid, token, false);
            }
        }
        return payload;
    }

    async fetchChapter(url) {
        let params = this.extractChapterParams(url);
        if (!params) {
            throw new Error(`Invalid Peach Tea Agency chapter URL: ${url}`);
        }
        let { bookId, uid } = params;
        await this.setupHeaders(url);
        let token = await this.getValidToken(url);
        let payload = await this.fetchChapterAction(url, bookId, uid, token);
        if (!payload || !payload.result) {
            throw new Error(`Failed to fetch chapter payload for ${url}`);
        }
        let result = payload.result;
        if (result.error || !result.data) {
            let msg = result.body?.message || result.body?.title || result.error || `HTTP ${result.status || "error"}`;
            throw new Error(`Failed to load chapter (${url}): ${msg}`);
        }
        let chapterData = result.data;
        if (chapterData.isManga) {
            throw new Error(`Chapter "${chapterData.title || uid}" is a manga/comic chapter and is not supported.`);
        }

        let contentHtml = chapterData.content;
        if (contentHtml && typeof contentHtml === "object" && contentHtml.iv) {
            let viewResponse = (await HttpClient.fetchJson(`${PeachteaParser.BASE_URL}/api/front/books/${bookId}/${uid}/view`, {
                method: "POST",
                credentials: "include",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": token ? `Bearer ${token}` : ""
                },
                body: JSON.stringify({
                    requestId: payload.requestId,
                    v: 0,
                    c: 0,
                    b: { s: 0, p: 0, v: 0, i: 0, t: 0 }
                })
            })).json;
            let keyHex = viewResponse?.key;
            if (!keyHex) {
                throw new Error(`Failed to fetch decryption key for chapter ${url}`);
            }
            contentHtml = await PeachteaParser.decryptChapterContent(contentHtml, keyHex);
            if (!contentHtml) {
                throw new Error(`Failed to decrypt chapter content for ${url}`);
            }
        }
        return this.buildChapter(chapterData, contentHtml || "", url);
    }

    buildChapter(chapterData, contentHtml, url) {
        let newDoc = Parser.makeEmptyDocForContent(url);
        let titleText = (chapterData.cosmeticTitle || chapterData.title || "").trim();
        if (titleText) {
            let heading = newDoc.dom.createElement("h1");
            heading.textContent = titleText;
            newDoc.content.appendChild(heading);
        }
        let sanitized = util.sanitize(contentHtml);
        util.moveChildElements(sanitized.body, newDoc.content);

        let note = chapterData.translatorNote;
        if (typeof note === "string" && note !== "undefined" && note !== "null") {
            let stripped = note.replace(/<[^>]*>/g, "").trim();
            if (stripped.length > 0) {
                let hr = newDoc.dom.createElement("hr");
                newDoc.content.appendChild(hr);
                let noteHeading = newDoc.dom.createElement("h3");
                noteHeading.textContent = "Translator's Note";
                newDoc.content.appendChild(noteHeading);
                let sanitizedNote = util.sanitize(note);
                util.moveChildElements(sanitizedNote.body, newDoc.content);
            }
        }
        return newDoc.dom;
    }

    findContent(dom) {
        return Parser.findConstructedContent(dom);
    }

    extractTitleImpl(dom) {
        return this.bookData?.book?.title || dom.querySelector("h1");
    }

    extractAuthor(dom) {
        return this.bookData?.book?.author?.trim() || super.extractAuthor(dom);
    }

    extractDescription() {
        let rawDesc = this.bookData?.description?.description;
        if (rawDesc) {
            return util.sanitize(rawDesc).body.textContent.trim();
        }
        return "";
    }

    extractSubject() {
        let tags = [this.bookData?.book?.mood, this.bookData?.book?.focus]
            .map(s => (typeof s === "string" ? s.trim() : ""))
            .filter(Boolean);
        return [...new Set(tags)].join(", ");
    }

    findCoverImageUrl() {
        let imageUrl = this.bookData?.cover?.image_url;
        if (!imageUrl) {
            return null;
        }
        return new URL(imageUrl, PeachteaParser.BASE_URL).href;
    }
}
