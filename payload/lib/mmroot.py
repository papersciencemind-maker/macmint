"""Install packages with the administrator's password.

pkexec shows the desktop's password box. That box cannot appear when the system counts another login of the same user
as the main one (Chrome Remote Desktop, for one), so then the installation runs in a terminal window with sudo.
"""
import shlex, shutil, subprocess

TERMINALS = (("gnome-terminal", ["--wait", "--"]), ("xfce4-terminal", ["--disable-server", "-x"]),
             ("mate-terminal", ["--disable-factory", "-x"]), ("konsole", ["--nofork", "-e"]), ("xterm", ["-e"]))


def no_password_box(stderr):
    return "authentication agent" in (stderr or "").lower()


def in_terminal(cmd):
    """Run cmd with sudo in a terminal window and wait for it. None when there is no terminal to use."""
    script = ('echo "MacMint: the desktop cannot show its password box here, so type your password below."; echo; '
              f'sudo {shlex.join(cmd)}; r=$?; echo; read -rp "Press Enter to close. "; exit $r')
    for name, flags in TERMINALS:
        if shutil.which(name):
            return subprocess.run([name, *flags, "bash", "-c", script]).returncode
    return None


def apt_install(*args):
    """apt-get install -y ARGS, as root. Returns (exit status, what went wrong)."""
    return as_root(["apt-get", "install", "-y", *args])


def apt_remove(*args):
    return as_root(["apt-get", "remove", "-y", *args])


def as_root(cmd):
    r = subprocess.run(["pkexec", *cmd], capture_output=True, text=True)
    if r.returncode != 0 and no_password_box(r.stderr):
        code = in_terminal(cmd)
        if code is not None:
            return code, ""
        return r.returncode, "No password box and no terminal. Run: sudo " + shlex.join(cmd)
    return r.returncode, (r.stderr or "").strip()
