"""
End-to-end run of the portal in a real Chromium against tests/fake-firebase.js.

  python3 tests/e2e.py [--pdf PATH] [--pdfjs DIR] [--shots DIR]

Serves the repo on localhost, swaps js/firebase.js for the fake, and walks:
sign-up → approval → create CBT + OMR tests → students write them → publish → results.
"""
import argparse, datetime, functools, http.server, os, re, sys, threading, time
from playwright.sync_api import sync_playwright, expect

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ap = argparse.ArgumentParser()
ap.add_argument('--pdf', default='/home/claude/pgt-paper.pdf')
ap.add_argument('--pdfjs', default='/home/claude/emu/node_modules/pdfjs-dist/build')
ap.add_argument('--shots', default='/home/claude/shots')
ap.add_argument('--fonts', action='store_true', help='load the real web fonts')
args = ap.parse_args()
os.makedirs(args.shots, exist_ok=True)

PORT = 8765
Handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
Handler.log_message = lambda *a: None
srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{PORT}/index.html'

ADMIN = ('hc80520@gmail.com', 'Sudhanshu Patel')
errors = []
step_no = 0


def step(msg):
    global step_no
    step_no += 1
    print(f'[{step_no:02d}] {msg}', flush=True)


def shot(page, name):
    page.wait_for_timeout(700)  # let entrance animations settle
    page.screenshot(path=os.path.join(args.shots, f'{name}.png'), full_page=False)


def route_all(ctx):
    fake = open(os.path.join(ROOT, 'tests', 'fake-firebase.js'), 'rb').read()
    ctx.route('**/js/firebase.js*', lambda r: r.fulfill(body=fake, content_type='text/javascript'))
    ctx.route('**/pdf.min.js', lambda r: r.fulfill(path=os.path.join(args.pdfjs, 'pdf.min.js'), content_type='text/javascript'))
    ctx.route('**/pdf.worker.min.js', lambda r: r.fulfill(path=os.path.join(args.pdfjs, 'pdf.worker.min.js'), content_type='text/javascript'))
    if not args.fonts:
        ctx.route('https://fonts.googleapis.com/**', lambda r: r.fulfill(body='', content_type='text/css'))
        ctx.route('https://fonts.gstatic.com/**', lambda r: r.abort())


def watch(page, who):
    page.on('console', lambda m: m.type == 'error' and errors.append(f'{who} console: {m.text}'))
    page.on('pageerror', lambda e: errors.append(f'{who} pageerror: {e}'))


def google_login(page, email, name):
    page.evaluate("([e,n]) => localStorage.setItem('__fake_google', JSON.stringify({email:e,name:n}))", [email, name])
    page.click('#google-btn')


def sign_out(page):
    if not page.locator('#user-btn').is_visible():
        page.goto(BASE + '#/')
    page.click('#user-btn')
    page.click('#signout-btn')
    expect(page.locator('#google-btn')).to_be_visible()


def local_dt(minutes_from_now):
    t = datetime.datetime.now() + datetime.timedelta(minutes=minutes_from_now)
    return t.strftime('%Y-%m-%dT%H:%M')


def run(p):
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={'width': 1366, 'height': 860})
    route_all(ctx)
    page = ctx.new_page()
    globals()['PAGE'] = page
    watch(page, 'main')
    page.set_default_timeout(8000)

    step('Open portal → login page')
    page.goto(BASE)
    page.evaluate('localStorage.clear()')
    page.reload()
    expect(page.locator('#google-btn')).to_be_visible()
    shot(page, '01-login')

    step('Ravi creates an account with e-mail → waiting for approval')
    page.click('#switch')
    page.fill('#f-name', 'ravi kumar')
    page.fill('#f-email', 'ravi@example.com')
    page.fill('#f-pass', 'secret123')
    page.click('#submit-btn')
    expect(page.locator('h1', has_text='Waiting for approval')).to_be_visible()
    shot(page, '02-pending')
    # pending users cannot open member pages
    page.goto(BASE + '#/dashboard')
    expect(page.locator('h1', has_text='Waiting for approval')).to_be_visible()
    sign_out(page)

    step('Priya signs in with Google → pending')
    google_login(page, 'priya@example.com', 'Priya Singh')
    expect(page.locator('h1', has_text='Waiting for approval')).to_be_visible()
    sign_out(page)

    step('Mohan signs in → pending (will be rejected)')
    google_login(page, 'mohan@example.com', 'Mohan Lal')
    expect(page.locator('h1', has_text='Waiting for approval')).to_be_visible()
    sign_out(page)

    step('Admin signs in → overview shows 3 requests')
    google_login(page, *ADMIN)
    expect(page.get_by_text('Welcome back, Sudhanshu')).to_be_visible()
    expect(page.locator('.nav .count')).to_have_text('3')
    shot(page, '03-admin-overview')

    step('Approve Ravi into group UPSC from overview')
    page.locator('tr', has_text='Ravi Kumar').get_by_role('button', name='Approve').click()
    page.fill('#ap-tag', 'UPSC')
    page.locator('.modal').get_by_role('button', name='Approve').click()
    expect(page.locator('.nav .count')).to_have_text('2')

    step('Students page: approve Priya as PGT, reject Mohan')
    page.click('.nav >> text=Students')
    page.locator('tr', has_text='Priya Singh').get_by_role('button', name='Approve').click()
    page.fill('#ap-tag', 'PGT')
    page.locator('.modal').get_by_role('button', name='Approve').click()
    page.locator('tr', has_text='Mohan Lal').get_by_role('button', name='Reject').click()
    expect(page.get_by_text('No pending requests')).to_be_visible()
    page.click('.tabs >> text=Approved')
    expect(page.locator('tr', has_text='Priya Singh')).to_contain_text('PGT')
    shot(page, '04-students')

    step('Tags: several per student, filter by tap, create, rename, delete')
    page.locator('tr', has_text='Ravi Kumar').locator('[data-ua="tags"]').click()
    page.fill('#et-tag', 'Morning')
    page.click('[data-tp-add]')
    expect(page.locator('.modal [data-tp="UPSC"]')).to_have_attribute('aria-pressed', 'true')
    shot(page, '04c-tag-picker')
    page.locator('.modal').get_by_role('button', name='Save tags').click()
    expect(page.locator('tr', has_text='Ravi Kumar').locator('[data-tag]')).to_have_count(2)
    page.locator('tr', has_text='Priya Singh').locator('[data-tag="PGT"]').click()
    expect(page.locator('tbody tr')).to_have_count(1)
    page.click('#tag-clear')
    page.click('#tag-create')
    page.fill('#tm-name', 'Evening')
    page.locator('.modal label', has_text='Priya Singh').click()
    page.locator('.modal').get_by_role('button', name='Create tag').click()
    expect(page.locator('tbody tr')).to_have_count(1)
    shot(page, '04d-tag-filter')
    page.click('#tag-rename')
    page.fill('#tr-name', 'Night')
    page.locator('.modal').get_by_role('button', name='Rename').click()
    expect(page.locator('.tag-bar [data-tag="Night"]')).to_have_class(re.compile(r'\bon\b'))
    page.click('#tag-delete')
    page.locator('.modal').get_by_role('button', name='Delete tag').click()
    expect(page.locator('.tag-bar [data-tag="Night"]')).to_have_count(0)
    expect(page.locator('tr', has_text='Priya Singh')).to_contain_text('PGT')
    ravi = page.locator('tr', has_text='Ravi Kumar')
    ravi.locator('[data-untag="UPSC"]').click()
    expect(page.locator('.modal')).to_contain_text('normal home screen')
    page.wait_for_timeout(300)
    shot(page, '04e-remove-tag')
    page.locator('.modal').get_by_role('button', name='Cancel').click()
    expect(ravi.locator('[data-tag]')).to_have_count(2)                # cancel keeps it
    ravi.locator('[data-untag="UPSC"]').click()
    page.locator('.modal').get_by_role('button', name='Remove tag').click()
    expect(ravi.locator('[data-tag="UPSC"]')).to_have_count(0)
    expect(ravi.locator('[data-tag="Morning"]')).to_have_count(1)      # the other tag stays
    ravi.locator('[data-ua="tags"]').click()
    page.click('.modal [data-tp="UPSC"]')
    page.locator('.modal').get_by_role('button', name='Save tags').click()
    expect(ravi.locator('[data-tag="UPSC"]')).to_have_count(1)

    step('Mistake notebook is switched on for Ravi only')
    page.locator('tr', has_text='Ravi Kumar').locator('[data-ua="notebook"]').click()
    expect(page.locator('tr', has_text='Ravi Kumar').locator('[role="switch"]')).to_have_attribute('aria-checked', 'true')
    page.goto(BASE + '#/dashboard')
    expect(page.locator('body')).to_have_class(re.compile('ivory'))   # no exam tag → normal home
    expect(page.locator('#nav')).not_to_contain_text('My mistakes')

    step('Create CBT test for UPSC group only')
    page.goto(BASE + '#/admin/exams/new')
    page.fill('#title', 'UPSC Prelims Mock 01 — Polity')
    page.fill('#desc', 'Indian Polity, Laxmikanth ch 1–10')
    page.click('[data-src-tab="paste"]')
    page.click('#insert-sample')
    raw = page.input_value('#q-raw')
    raw += """

Q3. Who is the ex-officio Chairman of the Rajya Sabha?
(a) President (b) Vice-President (c) Speaker (d) Prime Minister
Answer: b

Q4. Fundamental Duties were added by which amendment?
(a) 42nd
(b) 44th
(c) 73rd
(d) 86th
"""
    page.fill('#q-raw', raw)
    page.fill('#q-key', '4-a')
    page.click('#parse-btn')
    expect(page.locator('#q-preview')).to_contain_text('questions found')
    expect(page.locator('#q-preview')).to_contain_text('All have answers')
    step('Editor v2: add via JSON, edit, delete, undo')
    n0 = page.locator('#q-preview .item').count()
    page.click('[data-src-tab="json"]')
    page.click('[data-imode="add"]')
    page.fill('#json-raw', '[{"question":{"en":"Extra JSON question?"},"options":["p","q","r","s"],"answer":"c"}]')
    page.click('#import-json')
    expect(page.locator('#q-preview .item')).to_have_count(n0 + 1)
    page.locator('#q-preview .item').last.locator('[data-qa="edit"]').click()
    page.fill('[data-e="qEn"]', 'Edited by hand?')
    page.locator('.modal').get_by_role('button', name='Save question').click()
    expect(page.locator('#q-preview .item').last).to_contain_text('Edited by hand?')
    shot(page, '04b-editor-v2')
    page.locator('#q-preview .item').last.locator('[data-qa="del"]').click()
    expect(page.locator('#q-preview .item')).to_have_count(n0)
    page.click('#undo-q')
    expect(page.locator('#q-preview .item')).to_have_count(n0 + 1)
    page.locator('#q-preview .item').last.locator('[data-qa="del"]').click()
    expect(page.locator('#q-preview .item')).to_have_count(n0)
    page.click('#json-load')
    expect(page.locator('#json-raw')).to_have_value(re.compile('"question"'))
    page.click('[data-src-tab="paste"]')
    page.fill('#start', local_dt(-1))
    page.fill('#dur', '30')
    page.click('[data-preset="upsc-gs"]')
    page.click('.chip[data-pg="UPSC"]')
    page.click('#p-all')
    expect(page.locator('#people strong').first).to_have_text('1 selected')
    shot(page, '05-editor-cbt')
    page.click('#save-pub')
    page.locator('.modal').get_by_role('button', name='Publish').click()  # "start in the past" warning
    expect(page.locator('h1', has_text='UPSC Prelims Mock 01')).to_be_visible()
    cbt_url = page.url
    cbt_id = cbt_url.split('/admin/exams/')[1]
    expect(page.locator('.badge.live').first).to_be_visible()
    shot(page, '06-monitor-cbt')

    step('Admin previews the CBT paper')
    page.click('text=Preview')
    expect(page.locator('#qtext')).to_contain_text('President can promulgate')
    shot(page, '07-preview')
    page.click('#submit-top')
    page.locator('.modal').get_by_role('button', name='Submit now').click()
    expect(page.locator('h1', has_text='UPSC Prelims Mock 01')).to_be_visible()

    step('Create OMR test with uploaded PDF for PGT group')
    page.goto(BASE + '#/admin/exams/new')
    page.fill('#title', 'PGT Hindi Mock')
    page.check('input[name="mode"][value="omr"]')
    page.fill('#omr-count', '10')
    page.dispatch_event('#omr-count', 'change')
    page.set_input_files('#pdf-file', args.pdf)
    expect(page.locator('#src-box')).to_contain_text('Will upload on save')
    page.fill('#omr-key-text', '```json\n{"1":"a","2":"b","3":"c","4":"d","5":"a","6":"b","7":"c","8":"d","9":"a","10":"b"}\n```')
    page.click('#omr-fill')
    expect(page.locator('#omr-key-count')).to_have_text('10 of 10 answers set.')
    page.fill('#start', local_dt(-1))
    page.fill('#dur', '20')
    page.click('[data-preset="no-negative"]')
    page.click('.chip[data-pg="PGT"]')
    page.click('#p-all')
    shot(page, '08-editor-omr')
    page.click('#save-pub')
    page.locator('.modal').get_by_role('button', name='Publish').click()
    expect(page.locator('h1', has_text='PGT Hindi Mock')).to_be_visible(timeout=15000)
    omr_id = page.url.split('/admin/exams/')[1]

    step('Create a future draft test (nobody should see it)')
    page.goto(BASE + '#/admin/exams/new')
    page.fill('#title', 'Draft for later')
    page.click('[data-src-tab="paste"]')
    page.fill('#q-raw', 'Q1. x?\n(a) 1 (b) 2 (c) 3 (d) 4\nAnswer: a')
    page.fill('#start', local_dt(120))
    page.click('#save-draft')
    expect(page.locator('h1', has_text='Draft for later')).to_be_visible()
    sign_out(page)

    step('Ravi sees only the UPSC test')
    page.fill('#f-email', 'ravi@example.com')
    page.fill('#f-pass', 'secret123')
    page.click('#submit-btn')
    expect(page.locator('.iv-hero h1', has_text=', Ravi')).to_be_visible()   # the default: the plain first home
    expect(page.locator('body')).to_have_class(re.compile('ivory'))
    expect(page.locator('.iv-count')).to_have_text(re.compile(r'\d+\s*days? left|D-Day|मसूरी'))
    expect(page.locator('.exam-card')).to_have_count(1)
    for w in (360, 1366):
        page.set_viewport_size({'width': w, 'height': 860})
        assert page.evaluate('document.documentElement.scrollWidth - innerWidth') <= 0
        page.screenshot(path=os.path.join(args.shots, f'09-first-home-{w}.png'), full_page=True)
    page.evaluate("window.__fake.setTheme('dots')")
    expect(page.locator('.t-dots h1')).to_be_visible()
    expect(page.locator('.dt-dday')).to_contain_text('D-Day')
    expect(page.locator('.tt')).to_have_count(1)
    expect(page.locator('.tt.lead')).to_contain_text('UPSC Prelims Mock 01')
    shot(page, '09-dashboard')

    step('Every theme works: live change, tests listed, D-Day fits, no sideways scroll')
    ids = page.evaluate("import('./js/themes.js').then(m => m.THEMES.map(t => t.id))")
    assert len(ids) == 15
    for t in ids:
        page.evaluate("(t) => window.__fake.setTheme(t)", t)          # as if the admin had just picked it
        expect(page.locator(f'.t-{t}')).to_be_visible()
        expect(page.locator('body')).to_have_class(re.compile(f'th-{t}'))
        expect(page.locator('.tt.lead .tt-btn')).to_have_text('Start test')
        for w in (360, 390, 768, 1024, 1366):
            page.set_viewport_size({'width': w, 'height': 860})
            over = page.evaluate('document.documentElement.scrollWidth - innerWidth')
            assert over <= 0, f'{t}: sideways scroll at {w}: {over}'
    page.evaluate("window.__fake.setTheme('diya')")
    page.click('[data-light]')
    expect(page.locator('[data-light]')).to_have_text('Blow out')
    page.evaluate("window.__fake.setTheme('hill')")

    step('Ravi (UPSC) on the earlier home: nameplate, countdown, daily duty')
    expect(page.locator('body')).to_have_class(re.compile('look-upsc'))
    expect(page.locator('.up-switch')).to_have_count(0)
    expect(page.locator('.up-count')).to_be_visible()
    page.click('[data-svc="IPS"]')
    expect(page.locator('.up-plate')).to_contain_text('Ravi Kumar, IPS')
    for d in ('news', 'book', 'mcq'):
        page.check(f'[data-duty="{d}"]')
    expect(page.locator('.up-duty-head')).to_contain_text('1 day streak')
    page.reload()
    expect(page.locator('.up-plate')).to_contain_text('Ravi Kumar, IPS')
    expect(page.locator('.up-duty-head')).to_contain_text('1 day streak')
    page.wait_for_timeout(1800)
    page.screenshot(path=os.path.join(args.shots, '09b-upsc.png'), full_page=True)
    page.click('#user-btn')
    shot(page, '09a-upsc-menu')
    page.click('.up-lede')
    for w in (360, 390, 768, 1024):
        page.set_viewport_size({'width': w, 'height': 844})
        over = page.evaluate('document.documentElement.scrollWidth - innerWidth')
        assert over <= 0, f'sideways scroll at {w}: {over}'
        page.wait_for_timeout(300)
        page.screenshot(path=os.path.join(args.shots, f'09c-upsc-{w}.png'), full_page=True)
    page.set_viewport_size({'width': 1366, 'height': 860})

    step('Ravi cannot open the PGT test by URL')
    page.goto(BASE + f'#/exam/{omr_id}')
    expect(page.get_by_text('Test not available')).to_be_visible()
    page.goto(BASE + '#/dashboard')

    step('Ravi starts the CBT test')
    page.click('text=Start test')
    expect(page.locator('#start-btn')).to_be_disabled()
    page.check('#agree')
    page.click('#start-btn')
    expect(page.locator('#qtext')).to_contain_text('President can promulgate')
    page.click('[data-opt="c"]')             # Q1 correct
    page.click('#next')
    page.click('[data-opt="a"]')             # Q2 wrong (b)
    page.click('#mark-next')                 # mark Q2, go Q3
    page.keyboard.press('b')                 # Q3 correct via keyboard
    page.click('#next')                      # Q4 visited, unanswered
    expect(page.locator('#qn')).to_have_text('Question 4 of 4')
    expect(page.locator('#save-state')).to_contain_text('All answers saved', timeout=6000)
    shot(page, '10-runner-cbt')

    step('Reload mid-test → answers restored')
    page.reload()
    expect(page.locator('#qtext')).to_be_visible()
    expect(page.locator('.pal[data-q="0"]')).to_have_class('pal s-answered')
    expect(page.locator('.pal[data-q="1"]')).to_contain_text('2')
    cls1 = page.get_attribute('.pal[data-q="1"]', 'class')
    assert 's-answered-marked' in cls1, cls1
    cls3 = page.get_attribute('.pal[data-q="3"]', 'class')
    assert 's-skipped' in cls3, cls3

    step('Tab switch is counted')
    page.evaluate("Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'}); document.dispatchEvent(new Event('visibilitychange'))")
    page.evaluate("Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'visible'}); document.dispatchEvent(new Event('visibilitychange'))")
    expect(page.locator('.toast')).to_contain_text('You left the test window')

    step('Mobile layout of the runner')
    page.set_viewport_size({'width': 390, 'height': 844})
    page.wait_for_timeout(300)
    shot(page, '11-runner-mobile')
    page.click('.mobile-switch [data-pane="side"]')
    shot(page, '12-runner-mobile-palette')
    page.click('.pal[data-q="0"]')
    expect(page.locator('#qn')).to_have_text('Question 1 of 4')
    page.set_viewport_size({'width': 1366, 'height': 860})

    step('Ravi submits')
    page.click('#submit-top')
    expect(page.locator('.modal')).to_contain_text('answered 3 of 4')
    page.locator('.modal').get_by_role('button', name='Submit now').click()
    expect(page.get_by_text('Test submitted')).to_be_visible()
    shot(page, '13-submitted')
    page.goto(BASE + f'#/exam/{cbt_id}')
    expect(page.get_by_text('Test submitted')).to_be_visible()   # cannot re-enter
    sign_out(page)

    step('Priya writes the OMR test')
    google_login(page, 'priya@example.com', 'Priya Singh')
    expect(page.locator('.exam-card')).to_have_count(1)
    expect(page.locator('body')).to_have_class(re.compile('look-pgt'))
    expect(page.locator('#nav')).not_to_contain_text('My mistakes')
    page.goto(BASE + '#/mistakes')                                    # not allowed → sent home
    expect(page).to_have_url(re.compile('#/dashboard$'))
    expect(page.locator('.exam-card')).to_contain_text('PGT Hindi Mock')
    page.click('text=Start test')
    page.check('#agree')
    page.click('#start-btn')
    expect(page.locator('#omr .omr-row')).to_have_count(10)
    expect(page.locator('#paper-pane canvas').first).to_be_visible(timeout=15000)
    for q, k in [(0, 'a'), (1, 'b'), (2, 'a'), (3, 'd'), (4, 'a')]:   # 4 correct, 1 wrong (q3)
        page.click(f'#omr [data-q="{q}"][data-k="{k}"]')
    page.click('#omr [data-flag="6"]')
    page.wait_for_timeout(1800)
    shot(page, '14-runner-omr')
    page.click('#submit-side')
    page.locator('.modal').get_by_role('button', name='Submit now').click()
    expect(page.get_by_text('Test submitted')).to_be_visible()
    sign_out(page)

    step('Admin checks scores and publishes both results')
    google_login(page, *ADMIN)
    page.goto(BASE + f'#/admin/exams/{cbt_id}')
    row = page.locator('tr', has_text='Ravi Kumar')
    expect(row).to_contain_text('Submitted')
    # Q1 ✓, Q2 ✗, Q3 ✓, Q4 blank → 2*2 − 0.66 = 3.34
    expect(row).to_contain_text('3.34')
    shot(page, '15-monitor-scores')
    row.locator('[data-act="answers"]').click()
    expect(page.locator('.modal')).to_contain_text('answer sheet')
    expect(page.locator('.modal .ans-chip.wrong')).to_have_count(2)   # 1 in the grid + 1 in the legend
    expect(page.locator('.modal .ans-chip.correct').first).to_be_visible()
    expect(page.locator('.modal .ans-lists')).to_contain_text('Wrong (1): 2')
    page.click('.modal [data-af="wrong"]')
    expect(page.locator('.modal .review-item')).to_have_count(1)
    shot(page, '15b-admin-answers')
    page.locator('.modal-foot').get_by_role('button', name='Close').click()
    page.click('[data-act="publish-result"]')
    page.locator('.modal').get_by_role('button', name='Publish').click()
    expect(page.get_by_text('Result is published.')).to_be_visible()
    page.goto(BASE + f'#/admin/exams/{omr_id}')
    expect(page.locator('tr', has_text='Priya Singh')).to_contain_text('4')
    page.click('[data-act="publish-result"]')
    page.locator('.modal').get_by_role('button', name='Publish').click()
    expect(page.get_by_text('Result is published.')).to_be_visible()

    step('Admin schedules a future test for Ravi (lobby / auto-submit check)')
    page.goto(BASE + '#/admin/exams/new')
    page.fill('#title', 'Quick Check')
    csv_path = '/tmp/quick.csv'
    with open(csv_path, 'w', encoding='utf-8-sig') as fh:
        fh.write('section,question_en,a_en,b_en,c_en,d_en,question_hi,a_hi,b_hi,c_hi,d_hi,answer\n')
        fh.write('Maths,2+2?,3,4,5,6,२+२ कितना है?,३,४,५,६,b\n')
        fh.write('Maths,3+3?,6,7,8,9,३+३ कितना है?,६,७,८,९,a\n')
    page.set_input_files('#q-file', csv_path)
    expect(page.locator('#q-preview')).to_contain_text('2 questions found')
    expect(page.locator('#q-preview')).to_contain_text('English + Hindi')
    page.click('[data-pv="hi"]')
    expect(page.locator('#q-preview')).to_contain_text('कितना है')
    page.fill('#start', local_dt(60))
    page.fill('#dur', '10')
    page.click('[data-gtoggle="UPSC"]')
    expect(page.locator('#people strong').first).to_have_text('1 selected')
    page.click('#save-pub')
    expect(page.locator('h1', has_text='Quick Check')).to_be_visible()
    quick_id = page.url.split('/admin/exams/')[1]
    page.click('[data-act="extend"][data-min="5"]')
    expect(page.locator('.stat .hint').first).to_contain_text('15m')

    step('A student tagged UPSC later gets the test by herself')
    expect(page.locator('.stat .value').nth(1)).to_have_text('1')
    page.click('#nav >> text=Students')
    page.locator('tr', has_text='Priya Singh').locator('[data-ua="tags"]').click()
    page.click('.modal [data-tp="UPSC"]')
    page.click('.modal [data-tp="UPPSC"]')
    expect(page.locator('.modal [data-tp-note]')).to_contain_text('PGT opens first')
    page.locator('.modal').get_by_role('button', name='Save tags').click()
    shot(page, '16b-students')
    page.goto(BASE + f'#/admin/exams/{quick_id}')
    expect(page.locator('.stat .value').nth(1)).to_have_text('2')
    page.goto(BASE + f'#/admin/exams/{cbt_id}')                       # does not follow the tag
    expect(page.locator('h1', has_text='UPSC Prelims Mock 01')).to_be_visible()
    expect(page.locator('.stat .value').nth(1)).to_have_text('1')

    step('Admin: Themes tab, preview, D-Day, use a theme')
    page.click('#nav >> text=Themes')
    expect(page.locator('.tc-grid .tc')).to_have_count(15)
    expect(page.locator('.tc-old .tc')).to_have_count(2)
    expect(page.locator('.tc-old [data-theme="hill"]')).to_contain_text('In use now')
    page.wait_for_timeout(400)
    page.screenshot(path=os.path.join(args.shots, '26-themes.png'), full_page=True)
    page.locator('[data-theme="sand"]').get_by_text('Preview').click()
    expect(page.locator('.t-sand .tt')).to_have_count(4)
    page.click('[data-dday]')
    expect(page.locator('.t-sand h1')).to_have_text('D-Day')
    shot(page, '26b-preview-dday')
    page.click('.tc-bar >> text=Next')
    expect(page.locator('.t-board')).to_be_visible()
    page.click('.tc-bar >> text=All themes')
    expect(page.locator('body')).not_to_have_class(re.compile('look'))
    page.click('[data-use="dots"]')
    expect(page.locator('[data-theme="dots"]')).to_contain_text('In use now')
    page.set_viewport_size({'width': 390, 'height': 844})
    assert page.evaluate('document.documentElement.scrollWidth - innerWidth') <= 0
    shot(page, '26c-themes-phone')
    page.set_viewport_size({'width': 1366, 'height': 860})

    step('Tests list')
    page.goto(BASE + '#/admin/exams')
    expect(page.locator('tbody tr')).to_have_count(4)
    shot(page, '16-tests-list')
    sign_out(page)

    step('Ravi sees result with rank and review')
    page.fill('#f-email', 'ravi@example.com')
    page.fill('#f-pass', 'secret123')
    page.click('#submit-btn')
    page.click('text=View result')
    expect(page.locator('body')).not_to_have_class(re.compile('th-'))
    expect(page.locator('.score-hero')).to_contain_text('3.34')
    expect(page.locator('.score-hero')).to_contain_text('Rank 1 of 1')
    expect(page.locator('#neg')).to_contain_text('−0.66')
    expect(page.locator('#neg')).to_contain_text('3.34 → 4')
    expect(page.locator('.review-item')).to_have_count(4)
    page.click('[data-f="wrong"]')
    expect(page.locator('.review-item')).to_have_count(1)
    page.click('[data-f="all"]')
    shot(page, '17-result')
    page.evaluate('window.scrollTo(0, 900)')
    shot(page, '18-result-review')
    step('Ravi works through My mistakes')
    page.click('#nav >> text=My mistakes')
    expect(page.locator('.mk-list > div')).to_have_count(1)
    expect(page.locator('#mk-start')).to_be_disabled()                # returns tomorrow, not today
    page.evaluate("(id) => window.__fake.ageAttempt(id, 'u_ravi_example_com', 2)", cbt_id)
    page.reload()
    page.click('#mk-start')
    page.click('[data-pick="b"]')
    expect(page.locator('#mk-card')).to_contain_text('Right.')
    shot(page, '23-mistake-card')
    page.click('#mk-next')
    expect(page.locator('h1')).to_have_text('1 of 1 right')
    page.click('#mk-back')
    expect(page.locator('.mk-dots i.on')).to_have_count(1)
    shot(page, '24-mistakes')
    page.evaluate("localStorage.removeItem('portal.mistakes.u_ravi_example_com')")   # like another device
    page.reload()
    expect(page.locator('.mk-dots i.on')).to_have_count(1)
    page.evaluate("window.__fake.setUser('u_ravi_example_com', { mistakes: false })")   # admin switches it off meanwhile
    expect(page).to_have_url(re.compile('#/dashboard$'))
    expect(page.locator('#nav')).not_to_contain_text('My mistakes')

    step('Ravi opens My progress')
    page.click('#nav >> text=My progress')
    expect(page.locator('h1')).to_have_text('My progress')
    expect(page.locator('.prog-stats')).to_contain_text('Average score')
    expect(page.locator('.prog-stats')).to_contain_text('#1')
    expect(page.locator('table.table tbody tr')).to_have_count(1)
    expect(page.locator('.prog-two')).to_contain_text('Polity')
    shot(page, '22-progress')
    page.click('text=Review mistakes')
    expect(page.locator('.score-hero')).to_contain_text('Rank 1 of 1')
    sign_out(page)

    step('Ravi: waiting room → opens automatically → admin ends test → auto-submit')
    page.fill('#f-email', 'ravi@example.com')
    page.fill('#f-pass', 'secret123')
    page.click('#submit-btn')
    expect(page.locator('.tt.lead', has_text='Quick Check')).to_contain_text('Opens in')
    page.goto(BASE + f'#/exam/{quick_id}')
    expect(page.locator('#cd-m')).to_be_visible()
    shot(page, '20-lobby')
    page.evaluate("(id) => window.__fake.setExamTimes(id, Date.now() - 1000, Date.now() + 15*60000)", quick_id)
    expect(page.locator('#start-btn')).to_be_visible(timeout=6000)
    page.check('#agree')
    page.click('#start-btn')
    page.select_option('#lang-sel', 'both')
    expect(page.locator('#qtext .q-hi')).to_contain_text('कितना है')
    expect(page.locator('#qtext .q-en')).to_contain_text('2+2')
    shot(page, '21-both-lang')
    page.set_viewport_size({'width': 360, 'height': 740})
    box = page.locator('#submit-top').bounding_box()
    assert box and box['x'] >= 0 and box['x'] + box['width'] <= 360, box
    shot(page, '21b-both-lang-phone')
    page.set_viewport_size({'width': 1366, 'height': 860})
    page.click('[data-opt="b"]')
    expect(page.locator('#save-state')).to_contain_text('All answers saved', timeout=6000)
    page.evaluate("(id) => window.__fake.setExamTimes(id, Date.now() - 60000, Date.now() + 2500)", quick_id)
    expect(page.locator('.toast', has_text='changed the end time')).to_be_visible()
    expect(page.locator('h1', has_text='Test submitted')).to_be_visible(timeout=10000)
    att = page.evaluate("(id) => JSON.stringify(window.__fake.dump()[`exams/${id}/attempts/u_ravi_example_com`])", quick_id)
    assert '"status":"submitted"' in att and '"autoSubmitted":true' in att and '"0":"b"' in att, att
    sign_out(page)

    step('Priya has three exam tags: switches between home screens')
    google_login(page, 'priya@example.com', 'Priya Singh')
    expect(page.locator('body')).to_have_class(re.compile('look-pgt'))
    page.click('[data-tab="past"]')
    expect(page.locator('.exam-card', has_text='Quick Check')).to_have_count(1)
    for look in ('pgt', 'uppsc', 'upsc'):
        if look != 'pgt':
            page.click(f'[data-look="{look}"]')
        expect(page.locator('body')).to_have_class(re.compile(f'look-{look}'))
        if look == 'upsc':                       # the plain home has the switch too
            page.evaluate("window.__fake.setTheme('ivory')")
            expect(page.locator('.iv-count')).to_be_visible()
            expect(page.locator('[data-look="upsc"]')).to_have_attribute('aria-pressed', 'true')
        for w in (360, 390, 768, 1024, 1366):
            page.set_viewport_size({'width': w, 'height': 860})
            over = page.evaluate('document.documentElement.scrollWidth - innerWidth')
            assert over <= 0, f'{look}: sideways scroll at {w}: {over}'
            if w in (390, 1366):
                page.wait_for_timeout(900)
                page.screenshot(path=os.path.join(args.shots, f'25-{look}-{w}.png'), full_page=True)
    page.click('[data-look="uppsc"]')
    page.reload()
    expect(page.locator('body')).to_have_class(re.compile('look-uppsc'))   # choice is remembered

    step('Priya result (OMR)')
    page.goto(BASE + f'#/result/{omr_id}')
    expect(page.locator('.score-hero')).to_contain_text('4')
    expect(page.locator('#rv-paper canvas').first).to_be_visible(timeout=20000)
    expect(page.locator('#review .omr-row')).to_have_count(10)
    shot(page, '19-result-omr')
    sign_out(page)

    step('Blocked Mohan sees access removed')
    google_login(page, 'mohan@example.com', 'Mohan Lal')
    expect(page.locator('h1', has_text='Access removed')).to_be_visible()

    browser.close()


with sync_playwright() as pw:
    try:
        run(pw)
    except Exception:
        pg = globals().get('PAGE')
        if pg:
            print('FAILED AT', pg.url)
            pg.screenshot(path=os.path.join(args.shots, 'zz-failure.png'))
        raise
srv.shutdown()
real = [e for e in errors if 'favicon' not in e and 'fonts.gstatic' not in e and 'ERR_FAILED' not in e]
if real:
    print('\nBrowser errors:')
    for e in real:
        print('  ', e)
    sys.exit(1)
print('\nALL STEPS PASSED')
