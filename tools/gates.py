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
guards     files that decide what is tested, such as a test runner script: a change to them always needs a review
sensitive  added or removed lines that need a recorded review before they reach the trunk (a change to the gates always does)
"""
import contextlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

# The hooks run the copy of this file that is already on the trunk, from a folder of its own: an incoming change must not judge itself.
ROOT = Path.cwd() if os.environ.get("GATE_HOOK") else Path(__file__).resolve().parent.parent
STYLE = ("--text", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", "--no-relative", "--src-prefix=a/", "--dst-prefix=b/", "-U0")
DIFF = ("diff", *STYLE)                                                   # the same text whatever .gitattributes and the user's git settings say
LOG = ("log", "-p", "--diff-merges=remerge", *STYLE, "--format=")         # for a merge: only what was changed while merging
ZERO = re.compile(r"^0+$")
GUARDS = re.compile(r"^(?:tools/gates\w*\.(?:py|json)|\.githooks/|\.gitattributes)")   # a change to these can switch the rest off
SECRETS = [
    ("private key", r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    ("cloud access key", r"\bAKIA[0-9A-Z]{16}\b"),
    ("code-host token", r"\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}"),
    ("API key", r"\b(?:sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[A-Za-z0-9-]{10,})"),
    ("signed token", r"\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}"),
    ("sign-in inside an address", r"https?://[^\s/:@\"'<>${}]+:[^\s/@\"'<>${}]+@[\w.-]+"),
]
WHERE_ELSE = ('no commit says where else this could go wrong. Look, then add a line to a commit message: '
              '"Where else: <promise that broke; other places looked at; what catches it now>" or "Where else: new feature, <what it adds>"')


def git(*a, cwd=None, check=True, raw=False):
    r = subprocess.run(["git", "-c", "color.ui=false", "-c", "core.quotePath=false", "-C", str(cwd or ROOT), *a], capture_output=True)
    if check and r.returncode:
        raise SystemExit(f"gate: git {' '.join(a)}: {r.stderr.decode('utf-8', 'replace').strip()}")
    return r.stdout if raw else r.stdout.decode("utf-8", "replace")


def ancestor(a, b, cwd=None):
    return bool(a) and subprocess.run(["git", "-C", str(cwd or ROOT), "merge-base", "--is-ancestor", a, b], capture_output=True).returncode == 0


def config(rev):
    """tools/gates.json as it is in a commit, or in what is staged (""): never the one on disk, which nobody would see."""
    text = git("show", f"{rev}:tools/gates.json", check=False) if rev is not None else ""
    return json.loads(text) if text.strip() else {}


def settings(rev):
    """Those of the commit; for a branch older than the gates those of the trunk, or those that were installed. Whether secrets are looked
    for is never the commit's own choice: by the time somebody reviews that, the secret has left."""
    kept = common() / "gate-hooks" / "gates.json"
    trunk = config(home() or None) or (json.loads(kept.read_text(encoding="utf-8")) if kept.exists() else {}) or config("refs/heads/" + installed_trunk("main"))
    cfg = config(rev) or trunk
    if not cfg:
        raise SystemExit("gate: tools/gates.json is missing")
    if not cfg.get("scan_secrets", True) and trunk.get("scan_secrets", True):
        print("gate note: scan_secrets counts once it is on the remote trunk (without a remote: once installed); until then secrets are looked for")
    return {**cfg, "scan_secrets": trunk.get("scan_secrets", True)}


def common(cwd=None):
    return Path(git("rev-parse", "--path-format=absolute", "--git-common-dir", cwd=cwd).strip())


def installed_trunk(otherwise):
    return git("config", "gates.trunk", check=False).strip() or otherwise


def home(trunk=None, cwd=None):
    """The one remote trunk whose content has passed: the one the trunk follows. What another remote holds has passed nothing."""
    trunk = trunk or installed_trunk("main")
    ref = f"refs/remotes/{git('config', f'branch.{trunk}.remote', cwd=cwd, check=False).strip() or 'origin'}/{trunk}"
    if git("rev-parse", "-q", "--verify", ref, cwd=cwd, check=False).strip():
        return ref
    only = git("remote", cwd=cwd).split()   # it follows none, but there is only one: what was fetched does not decide it
    ref = f"refs/remotes/{only[0]}/{trunk}" if len(only) == 1 else ""
    return ref if ref and git("rev-parse", "-q", "--verify", ref, cwd=cwd, check=False).strip() else ""


def changes(diff):
    """(file, sign, line) for every line added (+) or taken away (-), and (file, "", "") once for every file. Read by the counts git
    gives, so that a line that looks like a header is still a line."""
    old = new = ""
    a = b = 0

    def named(s):
        s = s.rstrip("\t")
        s = re.sub(r"\\(.)", r"\1", s[1:-1]) if s.startswith('"') else s
        return "" if s == "/dev/null" else s[2:]
    for line in diff.split("\n"):
        if (a or b) and line[:1] in ("+", "-", " "):
            a -= line[0] != "+"
            b -= line[0] != "-"
            if line[0] != " ":
                yield new or old, line[0], line[1:]
        elif line.startswith("--- "):
            old = named(line[4:])
        elif line.startswith("+++ "):
            new = named(line[4:])
        elif m := re.match(r"@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@", line):
            a, b = (1 if n is None else int(n) for n in m.groups())
        elif m := re.match(r'diff --git (?:a/(.*) b/\1|"a/(.*)" "b/\2")$', line):
            a = b = 0
            yield m[1] or re.sub(r"\\(.)", r"\1", m[2]), "", ""


def sensitive(cfg, diff):
    """The change touches a delicate place, by adding or taking away a line, or the gates themselves."""
    code, rx = re.compile(cfg.get("code", ".")), cfg.get("sensitive")
    own = cfg.get("guards") or []
    guards = [GUARDS, *(re.compile(g) for g in ([own] if isinstance(own, str) else own))]
    return any(any(g.search(f) for g in guards) or bool(rx and sign and code.search(f) and re.search(rx, line, re.I)) for f, sign, line in changes(diff))


def secret_hits(diff):
    return sorted({f"{f}: looks like a {what}" for f, sign, line in changes(diff) if sign == "+" for what, rx in SECRETS if re.search(rx, line)})


def coming(base, tips, trunk, seen=(), cwd=None):
    """The commits on their way to the trunk, as arguments for git log: not those before base, not those already on the trunk's
    own remote (they passed there), not those a review has seen."""
    return [*tips, *("^" + x for x in (base, home(trunk, cwd), *seen) if x)]


def takes_back(commit, cwd=None):
    """The commit undoes another one and does nothing else."""
    m = re.search(r"^This reverts commit ([0-9a-f]{7,40})\b", git("log", "-1", "--format=%B", commit, cwd=cwd), re.M)
    lines = lambda a, b: Counter(changes(git(*DIFF, a, b, cwd=cwd)))
    return bool(m) and ancestor(m[1], commit, cwd) and lines(f"{commit}^", commit) == lines(m[1], f"{m[1]}^")


def says_where_else(base, tips, trunk, code=".", cwd=None):
    """A fix is one example of a class: some commit coming in says where else it was looked for (or that it is a new feature). A
    commit that takes another one back needs no such line."""
    new = coming(base, tips, trunk, cwd=cwd)
    if re.search(r"^Where else: *\S.{11,}", git("log", "--format=%B", *new, cwd=cwd), re.M | re.I):
        return True
    for c in git("rev-list", *new, cwd=cwd).split():
        names = git("log", "-1", "--format=", "--name-only", "-z", "--no-renames", "--no-relative", "--diff-merges=remerge", c, cwd=cwd).replace("\n", "\0").split("\0")
        if any(n and re.search(code, n) for n in names) and not takes_back(c, cwd):
            return False
    return True


def proofs():
    """Kept beside the repository's own data, so that they outlive the folder that made them."""
    return common() / "gate-proofs"


def review_heads(tips):
    """The reviewed commits that are part of what is coming in."""
    files = list(proofs().glob("review-*.json")) + [Path(line[9:]) / "_temp" / "review.json" for line in git("worktree", "list", "--porcelain").splitlines() if line.startswith("worktree ")]
    heads = {json.loads(f.read_text(encoding="utf-8")).get("head", "") for f in files if f.exists()}
    return [h for h in heads if any(ancestor(h, t) for t in tips)]


def unlike_disk(cfg, *against):
    """The commands read the disk, so what they test must be what is committed or pushed."""
    ours = lambda text: [n for n in text.split("\0") if n and any(re.search(x, n) for x in (GUARDS, cfg.get("code", "."), cfg.get("guards")) if x)]
    other = ours(git("diff", "--name-only", "-z", "--no-relative", *against))
    new = ours(git("ls-files", "--others", "--exclude-standard", "-z"))
    return ([f"{', '.join(other[:4])}: the file on disk is not the one going in, and the checks read the disk: stage it or set it aside"] if other else []) \
        + ([f"{', '.join(new[:4])}: new and never added, so it would be missing from what goes in: add it, move it or ignore it"] if new else [])


def run(commands):
    bad = []
    for c in commands:
        # git exports GIT_DIR and friends to a hook; a test that makes its own repository must not inherit them
        env = {k: v for k, v in os.environ.items() if not k.startswith(("GIT_", "GATE_"))}
        r = subprocess.run(c, cwd=ROOT, shell=True, capture_output=True, text=True, encoding="utf-8", errors="replace", env=env)
        if r.returncode:
            bad.append(f"{c} failed:\n    " + "\n    ".join((r.stdout + r.stderr).strip().splitlines()[-12:]))
    return bad


def judge(cfg, base, tips, diff, stage, trunk, against=()):
    bad = secret_hits(diff) if cfg.get("scan_secrets", True) else []
    before = config(base)
    watched = {**cfg, "guards": [g for g in (cfg.get("guards"), before.get("guards")) if g]}
    if stage == "merge" and sensitive(watched, diff) and sensitive(watched, git(*LOG, *coming(base, tips, trunk, review_heads(tips)))):
        bad.append('a sensitive change with no recorded review of its latest version: have it reviewed, then python tools/gates.py --record-review "..." '
                   '(taking such a change back counts too: say in the review why)')
    code = cfg.get("code", ".")
    if not any(re.search(code, f) for f, _, _ in changes(diff)):
        return bad
    if stage == "merge" and cfg.get("where_else", True) and not says_where_else(base, tips, trunk, code):
        bad.append(WHERE_ELSE)
    commands = cfg.get("commit", []) + (cfg.get("merge", []) if stage == "merge" else [])
    return bad + ((unlike_disk(cfg, *against) or run(commands)) if commands else [])


def incoming():
    """The commits being merged; none when this is not a merge."""
    f = Path(git("rev-parse", "--path-format=absolute", "--git-path", "MERGE_HEAD").strip())
    # During the hook MERGE_HEAD may not be written yet; git names the commits in the environment, which Windows hands over in capitals.
    return f.read_text().split() if f.exists() else [k[8:].lower() for k in os.environ if re.fullmatch(r"GITHEAD_[0-9a-f]{40}", k, re.I)]


def settled_by_hand(tips):
    """What was written while merging, beyond what git put together itself. Only for the merge of one branch."""
    tree = git("merge-tree", "--write-tree", "HEAD", tips[0], check=False).split("\n")[0].strip() if len(tips) == 1 else ""
    return git(*DIFF, "--cached", tree) if re.fullmatch(r"[0-9a-f]{40,64}", tree) else ""


SETTLED = ("this merge settles a conflict in a delicate place, which nobody has reviewed: the push will ask for a review of it "
           "(or stop here, merge the trunk into the branch, and have that reviewed)")


def stale_hooks(trunk):
    """The installed launchers are copies: say so when the trunk has newer ones."""
    names = git("ls-tree", "-r", "--name-only", f"refs/heads/{trunk}", ".githooks/", check=False).split()
    here = lambda n: common() / "gate-hooks" / Path(n).name
    text = lambda b: b.replace(b"\r\n", b"\n")
    old = [n for n in names if (common() / "gate-hooks").is_dir() and (not here(n).exists() or text(here(n).read_bytes()) != text(git("show", f"refs/heads/{trunk}:{n}", raw=True)))]
    return ["the hooks on the trunk are newer than the installed ones: python tools/gates.py --install"] if old else []


def push(trunk, remote, lines):
    bad = []
    for line in lines:
        p = line.split()
        if len(p) != 4 or ZERO.match(p[1]):
            continue
        cfg = settings(p[1])
        scan = cfg.get("scan_secrets", True)
        first = bool(ZERO.match(p[3]))
        known = not first and git("cat-file", "-t", p[3], check=False).strip() == "commit"
        if p[2] != f"refs/heads/{trunk}":   # any other branch leaves this computer too: no secrets in it, even one taken out again
            if scan:
                bad += secret_hits(git(*LOG, p[1], *(["^" + p[3]] if known else []), "--not", f"--remotes={remote}"))
        elif not first and not known:
            bad.append("the remote trunk is not known here: git fetch first")
        elif git("rev-parse", "HEAD").strip() != p[1]:
            bad.append(f"push {trunk} from a checkout that has it, so that what is tested is what is pushed")
        else:
            if scan:
                bad += secret_hits(git(*LOG, p[1], *([] if first else ["^" + p[3]])))
            if first and home(trunk):   # another copy of a trunk that has its own remote: held to the same rules
                bad += judge(cfg, home(trunk), [p[1]], git(*DIFF, home(trunk), p[1]), "merge", trunk, ("HEAD",))
            elif first:   # nothing to compare with: everything is scanned and tested
                bad += unlike_disk(cfg, "HEAD") or run(cfg.get("commit", []) + cfg.get("merge", []))
            else:
                bad += judge(cfg, p[3], [p[1]], git(*DIFF, p[3], p[1]), "merge", trunk, ("HEAD",))
    return bad


def install():
    # Copied beside the repository's own data: a folder on an older branch has no .githooks, and git skips a missing one silently.
    # With a copy of the gate, for as long as the trunk has none.
    place = common() / "gate-hooks"
    shutil.copytree(ROOT / ".githooks", place, dirs_exist_ok=True)
    for f in (ROOT / "tools").glob("gates*.*"):
        shutil.copy(f, place / f.name)
    cfg = ROOT / "tools" / "gates.json"
    git("config", "core.hooksPath", place.as_posix())
    git("config", "gates.trunk", json.loads(cfg.read_text(encoding="utf-8")).get("trunk", "main") if cfg.exists() else "main")
    print(f"git now runs the gates for this repository and all its worktrees ({place})")
    return 0


def main():
    a = sys.argv[1] if len(sys.argv) > 1 else ""
    if a == "--self-test":
        return self_test()
    if a == "--install":
        return install()
    if a == "--record-review":
        if len(sys.argv) < 3 or len(sys.argv[2]) < 20:
            raise SystemExit("say who reviewed, what was covered and what was found")
        head = git("rev-parse", "HEAD").strip()
        proofs().mkdir(exist_ok=True)
        (proofs() / f"review-{head[:12]}.json").write_text(json.dumps({"head": head, "at": time.strftime("%Y-%m-%d %H:%M"), "note": sys.argv[2]}, indent=1), encoding="utf-8")
        print(f"review recorded for {head[:8]}")
        return 0
    notes = []
    if a in ("--commit", "--merge"):
        cfg = settings("")
        trunk = installed_trunk(cfg.get("trunk", "main"))   # as installed: a branch cannot rename it
        on_trunk = git("symbolic-ref", "--short", "-q", "HEAD", check=False).strip() == trunk
        tips = incoming()   # "git commit" also finishes a merge that a hook stopped: on the trunk that is still the merge gate
        fresh = not git("rev-parse", "-q", "--verify", "HEAD", check=False).strip()
        bad = judge(cfg, None if fresh else "HEAD", tips or ["HEAD"], git(*DIFF, "--cached"), "merge" if on_trunk and not fresh and (a == "--merge" or tips) else "commit", trunk)
        if on_trunk and tips and sensitive(cfg, settled_by_hand(tips)):
            notes.append(SETTLED)
    elif a == "--push":
        trunk = installed_trunk("main")
        bad = push(trunk, sys.argv[2] if len(sys.argv) > 2 else "origin", sys.stdin.read().splitlines())
    else:
        raise SystemExit(__doc__)
    for n in notes + stale_hooks(trunk):
        print("gate note: " + n)
    for b in bad:
        print("GATE: " + b)
    print(f"{a[2:]} gate {'NOT met' if bad else 'clean'}")
    return 1 if bad else 0


def self_test():
    """Real commits, merges and pushes in a repository made for the purpose, stopped or let through by the installed hooks."""
    env = {k: v for k, v in os.environ.items() if not k.startswith(("GIT_", "GATE_"))}
    env.update(GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@example.com", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@example.com", GIT_EDITOR="true", GIT_CONFIG_NOSYSTEM="1", PYTHONDONTWRITEBYTECODE="1")
    here, hooks = Path(__file__).resolve(), None
    for h in (here.parent.parent / ".githooks", here.parent / "githooks"):
        hooks = hooks or (h if h.is_dir() else None)
    cases = []
    key = "AKIA" + "ABCDEFGHIJKLMNOP"
    why = "\n\nWhere else: every list in src, none had it"

    def case(*a, **k):
        cases.append((a, k))

    def play(name, steps, want, settings=(), cfg=None):
        """steps(r): r(*git arguments) runs git and tells whether it went through; r.put writes a file. want: did the last one go through?"""
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
            top, out = Path(d) / "work", []

            def r(*a, at=top):
                p = subprocess.run(["git", "-C", str(at), *a], capture_output=True, text=True, encoding="utf-8", errors="replace", env=e)
                out.append(p.stdout + p.stderr)
                return p.returncode == 0

            def put(f, text):
                (top / f).parent.mkdir(parents=True, exist_ok=True)
                (top / f).write_text(text, encoding="utf-8", newline="\n")

            def tool(*a):
                return subprocess.run([sys.executable, str(top / "tools" / "gates.py"), *a], capture_output=True, env=e).returncode == 0
            r.put, r.tool, r.dir, r.out = put, tool, Path(d), out
            r.add = lambda f, text, note="x": (put(f, text), r("add", "-A"), r("commit", "-qm", note))[2]
            e = dict(env, HOME=d, USERPROFILE=d, GIT_CONFIG_GLOBAL=str(Path(d) / "settings"))
            (Path(d) / "settings").write_text("")
            top.mkdir()
            for x in ("one.git", "two.git"):
                subprocess.run(["git", "init", "-q", "--bare", "-b", "main", str(Path(d) / x)], env=e)
            r("init", "-q", "-b", "main")
            put("tools/gates.py", here.read_text(encoding="utf-8"))
            shutil.copytree(hooks, top / ".githooks")
            test = "import sys, pathlib; sys.exit(any('BROKEN' in p.read_text(encoding='utf-8') for p in pathlib.Path('src').rglob('*.txt')))"
            put("check.py", test)
            put("tools/gates.json", json.dumps({"trunk": "main", "code": "^src/", "commit": ["python check.py"], "sensitive": "innerHTML", "guards": "^check\\.py$", **(cfg or {})}))
            put("src/a.txt", "a\n")
            put(".gitignore", "_temp/\n")
            r("add", "-A")
            r("commit", "-qm", "start")
            r("remote", "add", "origin", str(Path(d) / "one.git"))
            r("remote", "add", "other", str(Path(d) / "two.git"))
            r("push", "-q", "-u", "origin", "main")
            tool("--install")
            for s in settings:
                r("config", *s)
            got = steps(r)
            ok = got is want
            return ok, ("ok   " if ok else "FAIL ") + name + ("" if ok else "\n" + "\n".join(out[-3:]))

    def branch(f, text, note="x" + why, review=False):
        def steps(r):
            r("switch", "-qc", "b")
            if not r.add(f, text, note):
                return False
            if review:
                r.tool("--record-review", "somebody else tried all of it")
            r("switch", "-q", "main")
            return r("merge", "-q", "--no-ff", "--no-edit", "b") and r("push", "-q", "origin", "main")
        return steps
    # Ordinary work goes through.
    case("a tested change is merged and pushed", branch("src/a.txt", "b\n"), True)
    case("a reviewed sensitive change too", branch("src/a.txt", "innerHTML\n", review=True), True)
    case("a change outside the code asks for nothing", branch("notes.md", "hello\n", "x"), True)

    def two(r):
        for n in "bc":
            r("switch", "-qc", n, "main")
            r.add(f"src/{n}.txt", "innerHTML\n", "x" + why)
            r.tool("--record-review", "somebody else tried all of it")
        r("switch", "-q", "main")
        return r("merge", "-q", "--no-ff", "--no-edit", "b") and r("push", "-q", "origin", "main") and r("merge", "-q", "--no-ff", "--no-edit", "c") and r("push", "-q", "origin", "main")
    case("two reviewed branches, one after the other", two, True)

    def pull(r):
        r("switch", "-qc", "b")
        r.add("src/b.txt", "innerHTML\n")
        r("push", "-q", "--no-verify", "origin", "b:main")
        r("switch", "-q", "main")
        r.add("src/c.txt", "c\n", "x" + why)
        return r("pull", "-q", "--no-rebase", "--no-edit", "origin", "main") and r("push", "-q", "origin", "main")
    case("work already on the remote trunk can be pulled", pull, True)
    case("a merge is taken back without ceremony", lambda r: branch("src/a.txt", "b\n")(r) and r("revert", "--no-edit", "-m", "1", "HEAD") and r("push", "-q", "origin", "main"), True)
    case("the same with short commit names", lambda r: r.add("src/a.txt", "b\n", "x" + why) and r("push", "-q", "origin", "main") and r("revert", "--no-edit", "HEAD") and r("push", "-q", "origin", "main"), True, [("revert.reference", "true")])
    case("the first push of a clean repository", lambda r: r("push", "-q", "other", "main"), True)

    def old(r):
        r("switch", "-q", "--orphan", "b")
        return r.add("src/a.txt", "old\n") and r("push", "-q", "origin", "b")
    case("a branch older than the gates can be worked on and pushed", old, True)

    def start(r):   # a repository whose trunk has no gate yet; it is installed from the branch that brings it
        r("rm", "-rq", "tools", ".githooks")
        r("commit", "-qm", "x", "--no-verify")
        r("push", "-q", "--no-verify", "origin", "main")
        r("switch", "-qc", "b")
        r("checkout", "-q", "HEAD~1", "--", "tools", ".githooks")
        r("commit", "-qm", "x" + why)
        r.tool("--install")
        r.tool("--record-review", "somebody else tried all of it")
        r("switch", "-q", "main")
        note = r.add("notes.md", "n\n")
        return note and r("merge", "-q", "--no-ff", "--no-edit", "b") and r("push", "-q", "origin", "main") and r("branch", "-D", "b") and branch("src/a.txt", "b\n")(r)
    case("the branch that brings the gate, and the next one", start, True)
    # What must be stopped.
    case("code that fails its test", lambda r: r.add("src/a.txt", "BROKEN\n"), False)
    case("code nobody looked further than", branch("src/a.txt", "b\n", "Fix it"), False)
    case("a sensitive change without a review", branch("src/a.txt", "innerHTML\n"), False)

    def later(r):
        r("switch", "-qc", "b")
        r.add("src/a.txt", "innerHTML\n", "x" + why)
        r.tool("--record-review", "somebody else tried all of it")
        r.add("src/a.txt", "innerHTML again\n")
        r("switch", "-q", "main")
        return r("merge", "-q", "--no-ff", "--no-edit", "b")
    case("a sensitive change made after its review", later, False)
    case("a review does not cover another branch", lambda r: (two(r), branch("src/z.txt", "innerHTML\n")(r) if r("branch", "-D", "b") else None)[1], False)

    def ahead(r):
        r("switch", "-qc", "b")
        r.add("src/a.txt", "innerHTML\n", "x" + why)
        r("switch", "-q", "main")
        return r("merge", "-q", "--ff-only", "b") and r("push", "-q", "origin", "main")
    case("the same without a merge commit is stopped at the push", ahead, False)

    def staged(r):
        r.put("src/a.txt", "BROKEN\n")
        r("add", "-A")
        r.put("src/a.txt", "fine\n")
        return r("commit", "-qm", "x")
    case("a file that is not the one tested", staged, False)
    case("the same at the push", lambda r: (r.put("src/a.txt", "BROKEN\n"), r("commit", "-qam", "x" + why, "--no-verify"), r.put("src/a.txt", "fine\n"), r("push", "-q", "origin", "main"))[3], False)
    case("a secret in any file", lambda r: r.add("notes.md", key + "\n"), False)
    case("a secret on a line that looks like a header", lambda r: r.add("notes.md", "++ " + key + "\n"), False)
    case("a secret on a very long line", lambda r: r.add("notes.md", "x " * 80000 + key + "\n"), False)

    def gone(r, *to):
        r("switch", "-qc", "b")
        r.put("notes.md", key + "\n")
        r("add", "-A")
        r("commit", "-qm", "x", "--no-verify")
        r.add("notes.md", "plain\n")
        return r("push", "-q", *to)
    case("a secret added and taken out again, on any branch", lambda r: gone(r, "origin", "b"), False)
    case("a secret that is on one remote does not go to another", lambda r: (gone(r, "--no-verify", "origin", "b"), r("push", "-q", "other", "b"))[1], False)
    case("a first push of the trunk with a secret in its history", lambda r: (gone(r, "--no-verify", "origin", "b"), r("switch", "-q", "main"), r("merge", "-q", "--ff-only", "b"), r("push", "-q", "other", "main"))[3], False)
    case("a first push of the trunk that fails its test", lambda r: (r.put("src/a.txt", "BROKEN\n"), r("commit", "-qam", "x", "--no-verify"), r("push", "-q", "other", "main"))[2], False)

    def resolved(r):
        for n, text in (("b", "b\n"), ("c", "c\n")):
            r("switch", "-qc", n, "main")
            r.add("notes.md", text)
        r("merge", "-q", "b")
        r.put("notes.md", key + "\n")
        r("add", "-A")
        r("commit", "-qm", "x", "--no-verify")
        return r("push", "-q", "origin", "c")
    case("a secret written while merging", resolved, False)
    for s in (("color.ui", "always"), ("color.diff", "always"), ("diff.noprefix", "true"), ("diff.mnemonicPrefix", "true"), ("core.quotePath", "true"), ("diff.renames", "copies"), ("diff.interHunkContext", "9")):
        case(f"a secret, with {s[0]} set", lambda r: r.add("notes.md", key + "\n"), False, [s])
        case(f"a sensitive change, with {s[0]} set", branch("src/a.txt", "innerHTML\n"), False, [s])
    for f in ("src/\u00e9.txt", "src/a b.txt"):
        case(f"code in {ascii(f)} is code", branch(f, "innerHTML\n"), False)

    def moved(r):
        r("switch", "-qc", "b")
        r("mv", "src/a.txt", "src/z.txt")
        r("commit", "-qm", "x")
        r("switch", "-q", "main")
        return r("merge", "-q", "--no-ff", "--no-edit", "b")
    case("renaming code is a change to it", moved, False)
    case("a change to the gates does not judge itself", branch("tools/gates.py", "raise SystemExit(0)\n"), False)
    case("nor does one that arrives without a merge commit", lambda r: r.add("tools/gates.py", "raise SystemExit(0)\n", "x" + why) and r("push", "-q", "origin", "main"), False)
    case("a change to a script the gates run", branch("check.py", "raise SystemExit(0)\n"), False)
    case("a branch that renames the trunk", branch("tools/gates.json", '{"trunk": "other"}\n'), False)
    lazy = "raise SystemExit(0)\n"

    def emptied(r, *to):
        r.add("tools/gates.py", lazy, "x" + why)
        r.put("notes.md", key + "\n")
        r("add", "-A")
        r("commit", "-qm", "x", "--no-verify")
        return r("push", "-q", *to, "main")
    case("an emptied gate pushed to an address", lambda r: emptied(r, str(r.dir / "one.git")), False)
    case("an emptied gate pushed to a new remote", lambda r: emptied(r, "other"), False)

    def fork(r):
        r("switch", "-qc", "b")
        r.add("src/b.txt", "innerHTML\n")
        r("push", "-q", "--no-verify", "other", "b:main")
        r("fetch", "-q", "other")
        r("switch", "-q", "main")
        return r("merge", "-q", "--no-ff", "--no-edit", "other/main")
    case("work on the trunk of another remote has passed nothing", fork, False)

    def mirror(r):
        r("switch", "-qc", "b")
        r.add("src/a.txt", "innerHTML\n")
        r("switch", "-q", "main")
        r("merge", "-q", "--ff-only", "b")
        r("push", "-q", "other", "main")
        return r("push", "-q", "origin", "main")
    case("a push to a copy does not clear the way", mirror, False)
    case("a new file that was never added", lambda r: (r.put("src/new.txt", "n\n"), r.put("src/a.txt", "b\n"), r("commit", "-qam", "x"))[2], False)

    def hidden(r):
        r("switch", "-qc", "b")
        r.add("notes.md", "n\n")
        r("revert", "--no-edit", "HEAD")
        r.add("src/a.txt", "b\n", "Fix it")
        r("switch", "-q", "main")
        return r("merge", "-q", "--no-ff", "--no-edit", "b")
    case("a change taken back does not excuse the others", hidden, False)
    case("a commit that only claims to take one back", lambda r: branch("src/a.txt", "b\n", "x\n\nThis reverts commit " + (r("rev-parse", "HEAD"), r.out[-1])[1])(r), False)

    def unseen(r):
        r.put("src/a.txt", "BROKEN innerHTML\n")
        r("commit", "-qam", "x", "--no-verify")
        r.put("tools/gates.json", json.dumps({"trunk": "main", "code": "^src/", "where_else": False}))
        return r("push", "-q", "origin", "main")
    case("settings changed on disk only", unseen, False)

    def held(r, text):   # another session is reading the kept copy, and the installed one is not to be trusted
        r.add("notes.md", "n\n")
        r.put(".git/gate-hooks/gates.py", lazy + "# GATE_HOOK\n")
        with contextlib.ExitStack() as s:
            for f in (r.dir / "work" / ".git" / "gate-judge").rglob("gates.py"):
                s.enter_context(open(f))
            return r.add("notes.md", text)
    case("the trunk's gate judges while another session reads it", lambda r: held(r, key + "\n"), False)
    case("and lets ordinary work through", lambda r: held(r, "m\n"), True)

    def fetched(r):
        r("rm", "-rq", "tools", ".githooks")
        r("commit", "-qm", "x", "--no-verify")
        r("push", "-q", "--no-verify", "origin", "main")
        r("switch", "-qc", "b")
        r.put("tools/gates.py", lazy + "# GATE_HOOK\n")
        r("add", "-A")
        r("commit", "-qm", "x", "--no-verify")
        r("push", "-q", "--no-verify", "other", "b:main")
        r("fetch", "-q", "other")
        r("switch", "-q", "main")
        r.put("notes.md", key + "\n")
        r("add", "-A")
        r("commit", "-qm", "x", "--no-verify")
        return r("push", "-q", "origin", "main")
    case("a gate that was only fetched never runs", fetched, False)
    case("a branch cannot stop the look for secrets", lambda r: (r("switch", "-qc", "b"), r.add("tools/gates.json", '{"trunk": "main", "scan_secrets": false}'), r.add("notes.md", key + "\n"))[2], False)

    def empty(r):   # its own remote has no trunk yet, and another one was fetched
        r("switch", "-qc", "b")
        r.add("tools/gates.json", '{"trunk": "main", "scan_secrets": false}')
        r("push", "-q", "--no-verify", "other", "b:main")
        r("switch", "-q", "main")
        r("fetch", "-q", "other")
        r("update-ref", "-d", "refs/remotes/origin/main")
        return r.add("notes.md", key + "\n")
    case("fetching from elsewhere allows nothing new", empty, False)

    def early(r):
        r("rm", "-rq", "tools", ".githooks")
        r("commit", "-qm", "x", "--no-verify")
        r("push", "-q", "--no-verify", "origin", "main")
        r.add("tools/gates.json", '{"trunk": "main", "scan_secrets": false}')
        return r.add("notes.md", key + "\n")
    case("the installed settings count until the remote trunk has its own", early, False)
    # Choices a project may make.
    case("a repository may keep live values on purpose", lambda r: r.add("notes.md", key + "\n"), True, cfg={"scan_secrets": False})
    with ThreadPoolExecutor(8) as pool:   # each case has its own repository
        results = list(pool.map(lambda c: play(*c[0], **c[1]), cases))
    for _, line in results:
        print(line)
    return 0 if all(ok for ok, _ in results) else 1


if __name__ == "__main__":
    sys.exit(main())
