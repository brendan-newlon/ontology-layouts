"""Git runs these checks itself, so a bad commit, merge or push is stopped even when nobody remembers to look.

    python tools/gates.py --install      # once per clone (covers its worktrees): use .githooks
    python tools/gates.py --commit       # pre-commit hook: scan staged lines for secrets, run the "commit" commands
    python tools/gates.py --merge        # pre-merge-commit hook, on the trunk: also the "merge" commands and the review
    python tools/gates.py --push         # pre-push hook: a push of the trunk runs the same checks
    python tools/gates.py --record-review "who, what they covered, what they found, what was done"
    python tools/gates.py --self-test

tools/gates.json says what the project runs:
  {"trunk": "main", "code": "^(src|app)/", "commit": ["npm test"], "merge": ["npm run test:all"],
   "sensitive": "password|token|innerHTML"}
code       paths that need the commands (a change to other files is only scanned for secrets)
Code reaches the trunk only when a commit says where else the problem was looked for: a line "Where else: ..." in its message.
scan_secrets  false only for a private repository that keeps live values on purpose
sensitive  added or removed lines that need a recorded review before they reach the trunk (a change to the gates always does)
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIFF = ("diff", "--text", "--no-ext-diff", "-U0")   # as text whatever .gitattributes says
ZERO = re.compile(r"^0+$")
GUARDS = re.compile(r"^(?:tools/gates\.(?:py|json)|\.githooks/|\.gitattributes)")   # a change to these can switch the rest off
SECRETS = [
    ("private key", r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    ("cloud access key", r"\bAKIA[0-9A-Z]{16}\b"),
    ("code-host token", r"\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}"),
    ("API key", r"\b(?:sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[A-Za-z0-9-]{10,})"),
    ("signed token", r"\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}"),
    ("sign-in inside an address", r"https?://[^\s/:@\"'<>${}]+:[^\s/@\"'<>${}]+@[\w.-]+"),
]


def git(*a, check=True):
    r = subprocess.run(["git", "-C", str(ROOT), *a], capture_output=True)
    if check and r.returncode:
        raise SystemExit(f"gate: git {' '.join(a)}: {r.stderr.decode('utf-8', 'replace').strip()}")
    return r.stdout.decode("utf-8", "replace")


def ancestor(a, b):
    return bool(a) and subprocess.run(["git", "-C", str(ROOT), "merge-base", "--is-ancestor", a, b], capture_output=True).returncode == 0


def config():
    f = ROOT / "tools" / "gates.json"
    if not f.exists():
        raise SystemExit("gate: tools/gates.json is missing")
    return json.loads(f.read_text(encoding="utf-8"))


def added(diff):
    name = ""
    for line in diff.splitlines():
        if line.startswith("+++ "):
            name = line[6:]
        elif line.startswith("+") and len(line) < 100_000:
            yield name, line[1:]


def sensitive(cfg, diff):
    """The change touches a delicate place, by adding or taking away a line, or the gates themselves."""
    code, rx = re.compile(cfg.get("code", ".")), cfg.get("sensitive")
    old = new = ""
    for line in diff.splitlines():
        if line.startswith("--- "):
            old = line[6:]
        elif line.startswith("+++ "):
            new = line[6:]
            if GUARDS.search(old) or GUARDS.search(new):
                return True
        elif rx and line[:1] in "+-" and len(line) < 100_000 and (code.search(new) or code.search(old)) and re.search(rx, line[1:], re.I):
            return True
    return False


def secret_hits(diff):
    return [f"{n}: looks like a {what}" for n, line in added(diff) for what, rx in SECRETS if re.search(rx, line)]


def run(commands):
    bad = []
    for c in commands:
        # git exports GIT_DIR and friends to a hook; a test that makes its own repository must not inherit them
        env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        r = subprocess.run(c, cwd=ROOT, shell=True, capture_output=True, text=True, encoding="utf-8", errors="replace", env=env)
        if r.returncode:
            bad.append(f"{c} failed:\n    " + "\n    ".join((r.stdout + r.stderr).strip().splitlines()[-12:]))
    return bad


def reviewed(cfg, base, tip):
    """A review was recorded, in any worktree, for a commit that is part of what is coming in, and nothing sensitive changed after it."""
    for line in git("worktree", "list", "--porcelain").splitlines():
        f = Path(line[9:]) / "_temp" / "review.json" if line.startswith("worktree ") else None
        if f and f.exists():
            head = json.loads(f.read_text(encoding="utf-8")).get("head", "")
            if ancestor(head, tip) and not ancestor(head, base) and not sensitive(cfg, git(*DIFF, head, tip)):
                return True
    return False


def says_where_else(base, tip):
    """A fix is one example of a class: some commit coming in says where else it was looked for (or that it is a new feature)."""
    return bool(re.search(r"^Where else: *\S.{11,}", git("log", "--format=%B", f"{base}..{tip}"), re.M | re.I))


def judge(cfg, base, tip, diff, stage):
    bad = secret_hits(diff) if cfg.get("scan_secrets", True) else []
    code = re.compile(cfg.get("code", "."))
    if stage == "merge" and sensitive(cfg, diff) and not reviewed(cfg, base, tip):
        bad.append('a sensitive change with no recorded review of its latest version: have it reviewed, then python tools/gates.py --record-review "..."')
    if not any(code.search(n) for n in re.findall(r"^(?:\+\+\+ b|--- a)/(.*)$", diff, re.M)):
        return bad
    if stage == "merge" and cfg.get("where_else", True) and not says_where_else(base, tip):
        bad.append('no commit says where else this could go wrong. Look, then add a line to a commit message: '
                   '"Where else: <promise that broke; other places looked at; what catches it now>" or "Where else: new feature, <what it adds>"')
    return bad + run(cfg.get("commit", []) + (cfg.get("merge", []) if stage == "merge" else []))


def incoming():
    f = Path(git("rev-parse", "--path-format=absolute", "--git-path", "MERGE_HEAD").strip())
    # During the hook MERGE_HEAD may not be written yet; git names the commit in the environment, which Windows hands over in capitals.
    named = [k[8:].lower() for k in os.environ if re.fullmatch(r"GITHEAD_[0-9a-f]{40}", k, re.I)]
    return f.read_text().split()[0] if f.exists() else named[0] if named else "HEAD"


def main():
    a = sys.argv[1] if len(sys.argv) > 1 else ""
    if a == "--self-test":
        return self_test()
    if a == "--install":
        # Copied beside the repository's own data: a folder on an older branch has no .githooks, and git skips a missing one silently.
        home = Path(git("rev-parse", "--path-format=absolute", "--git-common-dir").strip()) / "gate-hooks"
        shutil.copytree(ROOT / ".githooks", home, dirs_exist_ok=True)
        git("config", "core.hooksPath", home.as_posix())
        git("config", "gates.trunk", config().get("trunk", "main"))
        print(f"git now runs the gates for this repository and all its worktrees ({home})")
        return 0
    if a == "--record-review":
        if len(sys.argv) < 3 or len(sys.argv[2]) < 20:
            raise SystemExit("say who reviewed, what was covered and what was found")
        (ROOT / "_temp").mkdir(exist_ok=True)
        (ROOT / "_temp" / "review.json").write_text(json.dumps({"head": git("rev-parse", "HEAD").strip(), "at": time.strftime("%Y-%m-%d %H:%M"), "note": sys.argv[2]}, indent=1), encoding="utf-8")
        return 0
    cfg = config()
    trunk = cfg.get("trunk", "main")
    if a in ("--commit", "--merge"):
        on_trunk = git("symbolic-ref", "--short", "-q", "HEAD", check=False).strip() == trunk
        tip = incoming()   # "git commit" also finishes a merge that a hook stopped: on the trunk that is still the merge gate
        bad = judge(cfg, "HEAD", tip, git(*DIFF, "--cached"), "merge" if on_trunk and (a == "--merge" or tip != "HEAD") else "commit")
    elif a == "--push":
        bad = []
        for line in sys.stdin.read().splitlines():
            p = line.split()
            if len(p) != 4 or ZERO.match(p[1]):
                continue
            if p[2] != f"refs/heads/{trunk}":   # any other branch leaves this computer too: no secrets in it
                if cfg.get("scan_secrets", True):
                    bad += secret_hits(git("log", "-p", "--text", "--no-ext-diff", "-U0", "--format=", p[1], "--not", "--remotes"))
                continue
            if ZERO.match(p[3]):
                continue
            if git("cat-file", "-t", p[3], check=False).strip() != "commit":
                bad.append("the remote trunk is not known here: git fetch first")
            elif git("rev-parse", "HEAD").strip() != p[1]:
                bad.append(f"push {trunk} from a checkout that has it, so that what is tested is what is pushed")
            else:
                if cfg.get("scan_secrets", True):   # also one that was added and taken out again
                    bad += secret_hits(git("log", "-p", "--text", "--no-ext-diff", "-U0", "--format=", p[1], "^" + p[3]))
                bad += judge(cfg, p[3], p[1], git(*DIFF, p[3], p[1]), "merge")
    else:
        raise SystemExit(__doc__)
    for b in bad:
        print("GATE: " + b)
    print(f"{a[2:]} gate {'NOT met' if bad else 'clean'}")
    return 1 if bad else 0


def self_test():
    global ROOT
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    os.environ.clear()
    os.environ.update(env, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@example.com", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@example.com")
    bad = 0

    def expect(name, ok):
        nonlocal bad
        bad += not ok
        print(("ok   " if ok else "FAIL ") + name)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
        ROOT = Path(d)
        (ROOT / "_temp").mkdir()
        (ROOT / "src").mkdir()
        (ROOT / ".gitignore").write_text("_temp/\n")

        def commit(path, text):
            (ROOT / path).write_text(text)
            git("add", "-A")
            git("commit", "-qm", "x")
            return git("rev-parse", "HEAD").strip()
        git("init", "-q", "-b", "main")
        one = commit("src/a.txt", "a\n")
        two = commit("src/a.txt", "b\n")
        three = commit("src/a.txt", "el.innerHTML = b\n")
        four = commit("notes.md", "AKIA" + "ABCDEFGHIJKLMNOP\n")
        five = commit("notes.md", "plain\n")
        ok, no = f'"{sys.executable}" -c "raise SystemExit(0)"', f'"{sys.executable}" -c "raise SystemExit(1)"'
        diff = lambda x, y: git("diff", "-U0", x, y)
        cfg = lambda **k: {"code": "^src/", "sensitive": "innerHTML", "where_else": False, **k}
        expect("code nobody looked further than needs a Where else line", len(judge(cfg(where_else=True), one, two, diff(one, two), "merge")) == 1)
        expect("a commit on a branch does not", judge(cfg(where_else=True), one, two, diff(one, two), "commit") == [])
        expect("a change outside the code does not", judge(cfg(where_else=True, scan_secrets=False), four, five, diff(four, five), "merge") == [])
        git("commit", "--allow-empty", "-qm", "x\n\nWhere else: every list in src, none had it")
        expect("the line in any commit coming in is enough", judge(cfg(where_else=True), one, "HEAD", diff(one, two), "merge") == [])
        expect("a failing command stops a commit", len(judge(cfg(commit=[no]), one, two, diff(one, two), "commit")) == 1)
        expect("a passing command lets it through", judge(cfg(commit=[ok]), one, two, diff(one, two), "commit") == [])
        expect("the slow command runs only for the trunk", judge(cfg(merge=[no]), one, two, diff(one, two), "commit") == [] and len(judge(cfg(merge=[no]), one, two, diff(one, two), "merge")) == 1)
        expect("a sensitive change needs a review", len(judge(cfg(), two, three, diff(two, three), "merge")) == 1)
        (ROOT / "_temp" / "review.json").write_text(json.dumps({"head": two}))
        expect("an older review does not count", len(judge(cfg(), two, three, diff(two, three), "merge")) == 1)
        (ROOT / "_temp" / "review.json").write_text(json.dumps({"head": three}))
        expect("a recorded review is accepted", judge(cfg(), two, three, diff(two, three), "merge") == [])
        later = commit("src/a.txt", "el.innerHTML = c\n")
        expect("a sensitive change after the review needs a new one", len(judge(cfg(), two, later, diff(two, later), "merge")) == 1)
        gone = commit("src/a.txt", "plain\n")
        expect("taking a sensitive line away needs a review too", len(judge(cfg(), later, gone, diff(later, gone), "merge")) == 1)
        (ROOT / "tools").mkdir()
        guard = commit("tools/gates.py", "x\n")
        expect("a change to the gates needs a review", len(judge(cfg(), gone, guard, diff(gone, guard), "merge")) == 1)
        os.environ["GITHEAD_" + "AB12" * 10] = "x"
        expect("the incoming commit is found in capitals too", incoming() == "ab12" * 10)
        del os.environ["GITHEAD_" + "AB12" * 10]
        expect("a secret is stopped in any file", len(judge(cfg(), three, four, diff(three, four), "commit")) == 1)
        expect("a repository may keep live values on purpose", judge(cfg(scan_secrets=False), three, four, diff(three, four), "commit") == [])
        expect("a change outside the code runs nothing", judge(cfg(commit=[no]), four, five, diff(four, five), "merge") == [])
        expect("deleting code counts as a change to it", (git("rm", "-q", "src/a.txt"), len(judge(cfg(commit=[no]), "HEAD", "HEAD", git("diff", "--cached", "-U0"), "commit")) == 1)[1])
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
