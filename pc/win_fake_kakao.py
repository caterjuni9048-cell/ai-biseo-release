# -*- coding: utf-8 -*-
"""윈도우에서 진짜 창으로 하는 시험: 카톡과 같은 모양의 가짜 창을 띄우고 tools/kakao_pc/kakao_send.py의 Win으로 보냄. 진짜 카톡은 건드리지 않음(이 파이썬 프로세스의 창만 봄).
  python tests/win_fake_kakao.py <kakao_send.py가 있는 폴더>"""
import ctypes, os, subprocess, sys, threading, time
from ctypes import wintypes as t
if '--child' in sys.argv:
    mode = sys.argv[-1]; u = ctypes.WinDLL('user32'); k = ctypes.WinDLL('kernel32'); ctypes.WinDLL('Msftedit.dll')
    LR = ctypes.c_ssize_t; WP = ctypes.WINFUNCTYPE(LR, t.HWND, t.UINT, t.WPARAM, t.LPARAM)
    u.DefWindowProcW.argtypes = u.CallWindowProcW.argtypes = None
    u.DefWindowProcW.argtypes, u.DefWindowProcW.restype = [t.HWND, t.UINT, t.WPARAM, t.LPARAM], LR
    u.CallWindowProcW.argtypes, u.CallWindowProcW.restype = [ctypes.c_void_p, t.HWND, t.UINT, t.WPARAM, t.LPARAM], LR
    u.CreateWindowExW.argtypes, u.CreateWindowExW.restype = [t.DWORD, t.LPCWSTR, t.LPCWSTR, t.DWORD, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, t.HWND, t.HMENU, t.HINSTANCE, t.LPVOID], t.HWND
    u.SetWindowLongPtrW.argtypes, u.SetWindowLongPtrW.restype = [t.HWND, ctypes.c_int, ctypes.c_void_p], ctypes.c_void_p
    u.SetWindowTextW.argtypes = [t.HWND, t.LPCWSTR]; u.GetWindowTextLengthW.argtypes = [t.HWND]
    class WC(ctypes.Structure): _fields_ = [('style', t.UINT), ('proc', WP), ('a', ctypes.c_int), ('b', ctypes.c_int), ('inst', t.HINSTANCE), ('icon', t.HICON), ('cur', t.HANDLE), ('bg', t.HBRUSH), ('menu', t.LPCWSTR), ('name', t.LPCWSTR)]
    base = WP(lambda h, m, w, l: u.DefWindowProcW(h, m, w, l)); keep = [base]
    for n in ('EVA_Window_Dblclk', 'EVA_ChildWindow', 'EVA_Window', 'EVA_ChildWindow_Dblclk'): u.RegisterClassW(ctypes.byref(WC(0, base, 0, 0, None, None, None, None, None, n)))
    C, V = 0x40000000, 0x10000000
    mk = lambda cls, title, style, p=None: u.CreateWindowExW(0, cls, title, style, 30, 30, 420, 300, p, None, None, None)
    def on_enter(h, f, lit=None):
        # lit = [전송] 버튼. 진짜 카톡(12/30 확인)처럼 WM_SETTEXT로 넣은 글은 버튼이 안 켜지고 EM_REPLACESEL이어야 켜짐
        old = ctypes.c_void_p()
        def pr(x, m, w, l):
            if m in (0x0C, 0xC2) and lit is not None: lit[0] = m == 0xC2; print('LIT' if lit[0] else 'DARK', flush=True)
            if m == 0x100 and w == 13: print('ENTER', flush=True); f(x); return 0
            if m == 0x102 and w == 13: return 0
            return u.CallWindowProcW(old, x, m, w, l)
        q = WP(pr); keep.append(q); old.value = u.SetWindowLongPtrW(h, -4, ctypes.cast(q, ctypes.c_void_p))
    def room(name, act):
        h = mk('EVA_Window_Dblclk', name, V | 0xC00000); e = mk('RICHEDIT50W', '쓰던 글' if act == 'draft' else '', C | V | 4 | 0x1000, h)
        lit = [False]
        on_enter(e, lambda x: None, lit)
    ROOM = '차량 오더 / E.T.C'
    m = mk('EVA_Window_Dblclk', '카카오톡', V | 0xC00000); o = mk('EVA_ChildWindow', 'OnlineMainView_0x01', C | V, m); v = mk('EVA_Window', 'ChatRoomListView_0x01', C | V, o); f = mk('Edit', '', C, v); mk('EVA_ChildWindow_Dblclk', 'LockModeView_0x01', C | (V if mode == 'lock' else 0), m)
    on_enter(f, lambda x: room(ROOM if mode != 'other' else '다른 방', mode))
    if mode in ('open', 'draft'): room(ROOM, mode)
    print('READY', flush=True); msg = t.MSG()
    threading.Timer(40, lambda: os._exit(0)).start()
    while u.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0: u.TranslateMessage(ctypes.byref(msg)); u.DispatchMessageW(ctypes.byref(msg))
    sys.exit()
sys.path.insert(0, sys.argv[1]); import kakao_send as K
TEXT = '# 시험 1건\n\n- 도착지 : 가나다 12-3 (라)\n- 끝 #@*&'; bad = 0
def one(mode, want, enters):
    global bad
    p = subprocess.Popen([sys.executable, os.path.abspath(__file__), '--child', mode], stdout=subprocess.PIPE, text=True, encoding='utf-8', errors='replace')
    try:
        p.stdout.readline(); w = K.Win(os.path.basename(sys.executable).lower()); tops = w.tops
        w.tops = lambda: [h for h in tops() if pid(w, h) == p.pid]; r = K.deliver(w, '차량 오더 / E.T.C', TEXT)
        if mode == 'open': r = K.deliver(w, '차량 오더 / E.T.C', TEXT)   # 두 번 눌러도 한 번만
        got = K.one_room(w, '차량 오더 / E.T.C'); same = bool(got) and K.body(w.text(got[1])) == K.body(TEXT)
        time.sleep(0.3)
    finally: p.kill()
    o = p.stdout.read(); n = o.count('ENTER'); same = same and 'DARK' not in o and o.count('LIT') == 1; ok = r[0] == want and n == enters and same == (want == 'pasted'); bad += not ok; print('PASS' if ok else 'FAIL', mode, r, 'Enter', n)
def pid(w, h): d = t.DWORD(); w.u.GetWindowThreadProcessId(h, ctypes.byref(d)); return d.value
for a in (('open', 'pasted', 0), ('find', 'pasted', 1), ('other', 'fail', 1), ('draft', 'fail', 0), ('lock', 'fail', 0)): one(*a)
print('실패', bad); sys.exit(1 if bad else 0)
