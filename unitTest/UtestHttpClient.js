
"use strict";

module("HttpClient");

QUnit.test("charsetFromHeaders", function (assert) {
    let evaluate = (val) => {
        let mockHeader = { get: () => val };
        return new FetchResponseHandler().charsetFromHeaders(mockHeader);
    };
 
    assert.equal(evaluate(null), "utf-8");
    assert.equal(evaluate("text/html"), "utf-8");
    assert.equal(evaluate("text/html; charset=utf-16"), "utf-16");
    assert.equal(evaluate("text/html; Charset=utf-17"), "utf-17");
    assert.equal(evaluate("text/html; Charset=\"utf-18\""), "utf-18");
    assert.equal(evaluate("text/html;Charset=\"utf-19\";something="), "utf-19");
    assert.equal(evaluate("text/html; Charset=utf-20 ;something="), "utf-20");
});

function createDummyFetchErrorHandler(response) {
    let handler = new FetchErrorHandler();
    handler.count = 0;
    handler.prompted = false;
    handler.retryFetch = function(url, wrapOptions) {
        ++handler.count;
        wrapOptions.retry.retryDelay.pop();
        return handler.onResponseError(url, wrapOptions, response);
    }
    handler.promptUserForRetry = function(url, wrapOptions, response, failError) {
        handler.prompted = true;
        return Promise.reject();
    }
    return {errorHandler: handler};
}

function testOnResponseError(assert, status, retries, prompted) {
    let done = assert.async(); 
    let response = {status: status}
    let wrapOptions = createDummyFetchErrorHandler(response);
    let handler = wrapOptions.errorHandler;
    return handler.onResponseError(null, wrapOptions, response)
        .catch(function() {
            assert.equal(handler.count, retries)
            assert.equal(handler.prompted, prompted)
            done();
        });
}

QUnit.test("onResponseError_404_error_fails_immediately", function (assert) {
    testOnResponseError(assert, 404, 0, false);
});

QUnit.test("onResponseError_500_error_retries_4_times", function (assert) {
    testOnResponseError(assert, 500, 4, false);
});

QUnit.test("onResponseError_504_error_retries_4_times", function (assert) {
    testOnResponseError(assert, 504, 4, true);
});

// some other test files permanently replace wrapFetchImpl, so keep the real one
const realWrapFetchImpl = HttpClient.wrapFetchImpl;

// Fetch an HTML page served with the given Content-Type header and raw bytes,
// going through HttpClient.wrapFetch, and return the text of its <p> element
async function fetchParagraphText(contentType, html, wrapOptions) {
    // char codes are used as the raw bytes, so this can hold any single byte encoding
    let bytes = Uint8Array.from(html, c => c.charCodeAt(0));
    let response = new Response(bytes, {headers: {"Content-Type": contentType}});
    Object.defineProperty(response, "url", {value: "https://example.com/page.htm"});
    let originalFetch = window.fetch;
    let currentWrapFetchImpl = HttpClient.wrapFetchImpl;
    window.fetch = () => Promise.resolve(response);
    HttpClient.wrapFetchImpl = realWrapFetchImpl;
    try {
        let xhr = await HttpClient.wrapFetch(response.url, wrapOptions);
        return xhr.responseXML.querySelector("p").textContent;
    } finally {
        window.fetch = originalFetch;
        HttpClient.wrapFetchImpl = currentWrapFetchImpl;
    }
}

QUnit.test("wrapFetch_usesMetaCharsetWhenHeaderHasNone", async function (assert) {
    // MS Word "smart quotes" in windows-1252, as in issue #1704
    let word = "<html><head><meta http-equiv=Content-Type content=\"text/html; charset=windows-1252\">"
        + "</head><body><p>\x93Bacchiocchi\x92s\x94 \x96</p></body></html>";
    assert.equal(await fetchParagraphText("text/html", word), "\u201CBacchiocchi\u2019s\u201D \u2013");

    // short form of the tag, after some script, as added by web.archive.org
    let mac = "<html><head><script>" + "x".repeat(1500) + "</script><meta charset='macintosh'>"
        + "</head><body><p>\xD2a\xD5\xD3</p></body></html>";
    assert.equal(await fetchParagraphText("text/html", mac), "\u201Ca\u2019\u201D");
});

QUnit.test("wrapFetch_charsetPrecedence", async function (assert) {
    let page = (meta, body) => "<html><head>" + meta + "</head><body><p>" + body + "</p></body></html>";
    let utf8Quote = "\xE2\x80\x99";
    let latinMeta = "<meta charset=\"windows-1252\">";

    // header wins over meta tag
    assert.equal(await fetchParagraphText("text/html; charset=utf-8", page(latinMeta, utf8Quote)), "\u2019");
    // byte order mark wins over meta tag
    assert.equal(await fetchParagraphText("text/html", "\xEF\xBB\xBF" + page(latinMeta, utf8Quote)), "\u2019");
    // unknown, utf-16 or commented out meta charset falls back to utf-8
    for (let meta of ["<meta charset=\"no-such-charset\">", "<meta charset=\"utf-16\">", "<!--" + latinMeta + "-->", ""]) {
        assert.equal(await fetchParagraphText("text/html", page(meta, utf8Quote)), "\u2019", meta);
    }
    // a parser's own decoder is still used
    let options = {makeTextDecoder: () => new TextDecoder("utf-8")};
    assert.equal(await fetchParagraphText("text/html", page(latinMeta, utf8Quote), options), "\u2019");
});
