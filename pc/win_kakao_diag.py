# -*- coding: utf-8 -*-
"""카톡 입력칸 진단(전송 안 함: Enter를 누르는 코드가 없음). 글 내용은 출력하지 않음.
  python win_kakao_diag.py <kakao_send.py 폴더> own            가짜 창에서만: 글 넣는 방법마다 '글 바뀜' 알림(EN_CHANGE)이 오는지
  python win_kakao_diag.py <kakao_send.py 폴더> read "방 이름"  방 입력칸을 읽기만 함
  python win_kakao_diag.py <kakao_send.py 폴더> put "방 이름"   입력칸이 비었을 때만 '.'을 넣어 [전송] 버튼 색을 보고 바로 지움"""
import ctypes, os, subprocess, sys, time
from ctypes import wintypes as t
sys.path.insert(0, sys.argv[1]); mode = sys.argv[2]
u = ctypes.WinDLL('user32'); g = ctypes.WinDLL('gdi32')
u.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
LR = ctypes.c_ssize_t
if mode == 'child':
    ctypes.WinDLL('Msftedit.dll'); WP = ctypes.WINFUNCTYPE(LR, t.HWND, t.UINT, t.WPARAM, t.LPARAM)
    u.DefWindowProcW.argtypes, u.DefWindowProcW.restype = [t.HWND, t.UINT, t.WPARAM, t.LPARAM], LR
    u.CreateWindowExW.argtypes, u.CreateWindowExW.restype = [t.DWORD, t.LPCWSTR, t.LPCWSTR, t.DWORD, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, t.HWND, t.HMENU, t.HINSTANCE, t.LPVOID], t.HWND
    u.SendMessageW.argtypes, u.SendMessageW.restype = [t.HWND, t.UINT, t.WPARAM, t.LPARAM], LR
    class WC(ctypes.Structure): _fields_ = [('style', t.UINT), ('proc', WP), ('a', ctypes.c_int), ('b', ctypes.c_int), ('inst', t.HINSTANCE), ('icon', t.HICON), ('cur', t.HANDLE), ('bg', t.HBRUSH), ('menu', t.LPCWSTR), ('name', t.LPCWSTR)]
    def proc(h, m, w, l):
        if m == 0x111 and (w >> 16) == 0x300: print('EN_CHANGE', flush=True)
        return u.DefWindowProcW(h, m, w, l)
    p = WP(proc); u.RegisterClassW(ctypes.byref(WC(0, p, 0, 0, None, None, None, None, None, 'DiagTop')))
    h = u.CreateWindowExW(0, 'DiagTop', 'DiagTop', 0xC00000, 0, 0, 300, 200, None, None, None, None)
    e = u.CreateWindowExW(0, 'RICHEDIT50W', '', 0x50001004, 0, 0, 280, 150, h, None, None, None)
    u.SendMessageW(e, 0x445, 0, 1)   # EM_SETEVENTMASK ENM_CHANGE
    print(e, flush=True); msg = t.MSG(); u.SetTimer(h, 1, 20000, None)
    while u.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0 and msg.message != 0x113: u.TranslateMessage(ctypes.byref(msg)); u.DispatchMessageW(ctypes.byref(msg))
    sys.exit()
import kakao_send as K
w = K.Win()
def settext(h, s): w.settext(h, s)
def replace(h, s):
    w._send(h, 0xB1, 0, ctypes.c_void_p(-1)); w._send(h, 0xC2, 1, w.c.cast(w.c.c_wchar_p(s), w.c.c_void_p))
if mode == 'own':
    for name, f in (('WM_SETTEXT(지금 방식)', settext), ('EM_REPLACESEL', replace)):
        p = subprocess.Popen([sys.executable, os.path.abspath(__file__), sys.argv[1], 'child'], stdout=subprocess.PIPE, text=True, encoding='utf-8', errors='replace')
        e = int(p.stdout.readline()); s = '가 1\r\n\r\n나 2'; f(e, s); time.sleep(0.4); same = K.body(w.text(e)) == K.body(s); raw = repr(w.text(e))
        f(e, ''); time.sleep(0.2); left = repr(w.text(e)); p.kill(); print(name, '→ EN_CHANGE', p.stdout.read().count('EN_CHANGE'), '회 / 글 같음', same, raw, '/ 지운 뒤', left)
    sys.exit()
def button(h):
    """창 오른쪽 아래 띠에서 노란 점(켜진 [전송]) 수. 창을 앞으로 꺼내지 않음"""
    r = t.RECT(); u.GetWindowRect(h, ctypes.byref(r)); W, H = r.right - r.left, r.bottom - r.top
    u.GetDC.restype = g.CreateCompatibleDC.restype = g.CreateCompatibleBitmap.restype = t.HANDLE
    g.CreateCompatibleDC.argtypes = [t.HANDLE]; g.CreateCompatibleBitmap.argtypes = [t.HANDLE, ctypes.c_int, ctypes.c_int]; g.SelectObject.argtypes = [t.HANDLE, t.HANDLE]
    u.PrintWindow.argtypes = [t.HWND, t.HANDLE, t.UINT]; g.GetPixel.argtypes, g.GetPixel.restype = [t.HANDLE, ctypes.c_int, ctypes.c_int], t.DWORD
    d0 = u.GetDC(None); d = g.CreateCompatibleDC(d0); g.SelectObject(d, g.CreateCompatibleBitmap(d0, W, H)); u.PrintWindow(h, d, 2)
    px = [g.GetPixel(d, x, y) for y in range(H - 60, H - 8, 4) for x in range(int(W * 0.72), W - 8, 4)]
    px = [(c & 255, c >> 8 & 255, c >> 16 & 255) for c in px]; top = max(set(px), key=px.count)
    return f'노란 점 {sum(1 for a, b, c in px if a > 225 and b > 190 and c < 110)}/{len(px)}, 가장 많은 색 {top}, 창 {W}x{H}'
got = K.one_room(w, sys.argv[3])
if not got: print('방 창이 열려 있지 않음'); sys.exit(1)
h, box = got; s = w.text(box); st = u.GetWindowLongW(box, -16)
print('입력칸', '비어 있음' if K.flat(s) in K.HOLDER else f'글 {len(s)}자', '앞 줄바꿈', len(s) - len(s.lstrip('\r\n')), '뒤 줄바꿈', len(s) - len(s.rstrip('\r\n')), '모양', hex(st & 0xffffffff), '알림 설정', hex(w._send(box, 0x43B, 0, None)), '바뀜 표시', w._send(box, 0xB8, 0, None))
print('버튼(지금)', button(h))
if mode == 'put':
    if K.flat(s) not in K.HOLDER: print('쓰던 글이 있어 하지 않음'); sys.exit(1)
    for name, f in (('WM_SETTEXT(지금 방식)', settext), ('EM_REPLACESEL', replace)):
        try: f(box, '.'); time.sleep(1); print(name, '넣은 뒤: 글', repr(w.text(box)), button(h))
        finally: f(box, '')
        time.sleep(1); print(name, '지운 뒤:', '비어 있음' if K.flat(w.text(box)) in K.HOLDER else '남음', button(h))
