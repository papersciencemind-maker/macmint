"""The newest release of a project on GitHub. Its API answers 60 questions an hour for a whole network, which people who share an address
(a dormitory, a company, some providers) use up together. The ordinary pages have no such limit, so they are asked when the API refuses."""
import html, json, re, urllib.error, urllib.request
from time import monotonic, sleep

HUB = "https://github.com/"


def _open(url, agent, timeout, method="GET", **headers):
    request, begun = urllib.request.Request(url, method=method, headers={"User-Agent": agent, **headers}), monotonic()
    try:
        return urllib.request.urlopen(request, timeout=timeout)
    except urllib.error.HTTPError:
        raise
    except OSError:                         # a name not found for a moment, a connection cut: once more, unless it took long already
        if monotonic() - begun > 3:
            raise
    sleep(1.5)
    return urllib.request.urlopen(request, timeout=timeout)


def _words(page):
    """The notes as the feed has them (HTML), back to lines with "- " before the points."""
    page = re.sub(r"<details.*?</details>", "", page, flags=re.S)
    page = re.sub(r"<li[^>]*>\s*", "- ", page)
    page = re.sub(r"</(?:p|h\d|ul|ol)>", "\n\n", re.sub(r"\n\s*", "\n", page))
    return re.sub(r"\n{3,}", "\n\n", html.unescape(re.sub(r"<[^>]+>", "", page))).strip()


def _notes(repo, tag, agent, timeout):
    try:
        with _open(HUB + repo + "/releases.atom", agent, timeout) as f:
            feed = f.read(2_000_000).decode("utf-8", "replace")
    except (OSError, ValueError):
        return ""
    for entry in re.findall(r"<entry>.*?</entry>", feed, flags=re.S):
        if f"/releases/tag/{tag}\"" in entry:
            body = re.search(r"<content[^>]*>(.*?)</content>", entry, flags=re.S)
            return _words(html.unescape(body.group(1))) if body else ""
    return ""


def _pages(repo, agent, timeout, whole):
    """The same answer from the ordinary pages: /releases/latest leads to the page of the newest one."""
    with _open(HUB + repo + "/releases/latest", agent, timeout, "HEAD") as f:
        page = f.geturl()
    found = re.fullmatch(re.escape(HUB + repo) + r"/releases/tag/([\w.+~-]+)", page)
    if not found:
        raise RuntimeError("no release")
    tag = found.group(1)
    answer = {"tag_name": tag, "html_url": page, "body": "", "assets": []}
    if not whole:
        return answer
    for kind in ("all", "amd64"):           # every package of the family is named like this
        name = f"{repo.rsplit('/', 1)[1]}_{tag.lstrip('v')}_{kind}.deb"
        url = f"{HUB}{repo}/releases/download/{tag}/{name}"
        try:
            with _open(url, agent, timeout, "HEAD") as f:
                size = int(f.headers.get("Content-Length") or 0)
        except (urllib.error.HTTPError, ValueError):
            continue
        answer["assets"].append({"name": name, "browser_download_url": url, "size": size})
        break
    answer["body"] = _notes(repo, tag, agent, timeout)
    return answer


def latest(repo, agent="macmint", timeout=8, whole=True):
    """-> tag_name, html_url, body and assets (name, browser_download_url, size); whole=False: tag_name and html_url are enough.
    Raises when neither answers, with what both said."""
    try:
        with _open(f"https://api.github.com/repos/{repo}/releases/latest", agent, timeout, Accept="application/vnd.github+json") as f:
            answer = json.load(f)
        if answer.get("tag_name"):
            return answer
        raise RuntimeError("no release")
    except Exception as first:
        try:
            return _pages(repo, agent, timeout, whole)
        except Exception as second:
            raise RuntimeError(f"{first}; {second}") from first
