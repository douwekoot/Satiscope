// The scenes of the launch video, in order. To add one, add an entry; `npm run video` numbers, cuts and joins them.
//
// name    label in the strip; also the name for --only. `strip: false` fills the picture without the strip.
// title   heading in the strip. Headings that are on the website are copied from it word for word.
// page    where it starts: a page of the demo site (`#/doctor`), or a file under /site/.
// cover   colour of the tiles that close it (teal unless it says orange); the next scene opens from the same tiles.
// sharp   how many pixels the page draws per app pixel (2); more for a scene that goes closer.
// ready   what must be on the page before filming.
// prepare runs before filming (open a panel, close a menu); it is not in the video.
// film    the scene. `s` is the camera operator in record.js: s.hold(ms), s.move(target, ms), s.click(target),
//         s.drag(dx, dy, ms), s.wheel(steps, ms), s.replay(i), s.sound(kind), s.look(target | null, {zoom, ms, wait}). A target is a selector, a locator or {x, y} in app pixels.

// The website's own opening and closing sections, without the bits that only make sense on a page.
const only = (id, css) => async (s) => {
    await s.app.locator('body').evaluate((body, [keep, extra]) => {
        const st = document.createElement('style');
        st.textContent = `.bar,.how,.end,#see,main>div,.row{display:none!important}.stage{display:none!important}
            #${keep}{display:flex!important;min-height:100vh!important;height:100vh}${extra}`;
        document.head.append(st);
        window.dispatchEvent(new Event('load')); // draws the tiles again for the new height
    }, [id, css]);
};

// Where a place on the map (metres) is now, in app pixels. The page keeps its view in the browser's storage.
const onMap = (s, x, y) => s.app.locator('canvas').first().evaluate((canvas, [px, py]) => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('sc-map-view'));
    const v = JSON.parse(localStorage.getItem(key));
    const r = canvas.getBoundingClientRect();
    return {x: r.x + r.width / 2 + (px - v.cx) * v.scale, y: r.y + r.height / 2 + (py - v.cy) * v.scale};
}, [x, y]);

export const scenes = [
    {
        name: 'Opening', strip: false, page: '/site/index.html', ready: '#top h1', cover: 'orange',
        prepare: only('top', '#top{padding-top:0}#top .copy{padding-top:120px}#top h1{font-size:84px}#top .sentence{font-size:26px;margin-top:22px}'),
        film: async (s) => {
            await s.hold(3000);
        },
    },
    {
        name: 'Dashboard', title: 'Problems come first', page: '#/dashboard', ready: '.plist tr:has-text("No power")',
        film: async (s) => {
            await s.hold(900);
            await s.look({x: 650, y: 300}, {zoom: 1.6, ms: 1100});
            await s.hold(1300);
            await s.replay(1);
            await s.hold(1700);
            await s.look({x: 1130, y: 420}, {zoom: 1.6, ms: 1100});
            await s.hold(2300);
        },
    },
    {
        name: 'Map', title: 'The whole factory on one map', page: '#/map', ready: 'canvas',
        film: async (s) => {
            const at = [-711, 2580]; // the Copper Ingot factory of the demo world
            await s.hold(700);
            await s.move(await onMap(s, ...at), 900);
            await s.wheel(-26, 1900);
            await s.hold(200);
            await s.drag(210, -200, 700);
            await s.hold(650); // the page saves its view half a second after the last move
            await s.click(await onMap(s, -722.5, 2619.3), 600); // a Smelter without Copper Ore
            await s.look({x: 697, y: 390}, {zoom: 1.45, ms: 1000});
            await s.hold(2400);
        },
    },
    {
        name: 'Doctor', title: 'Doctor gives the numbers', page: '#/doctor', ready: 'text=Pick one option',
        film: async (s) => {
            await s.hold(700);
            await s.look({x: 1130, y: 330}, {zoom: 1.7, ms: 1100});
            await s.hold(2600);
            await s.look({x: 1130, y: 470}, {zoom: 1.7, ms: 900});
            await s.click('button:has-text("Add to Work")', 1100);
            s.sound('done');
            await s.hold(1500);
        },
    },
    {
        name: 'Flow', title: 'Follow every item', page: '#/flow', ready: 'text=Items per minute',
        film: async (s) => {
            await s.hold(700);
            await s.look({x: 697, y: 330}, {zoom: 1.45, ms: 1100});
            await s.click('svg text:has-text("Iron Ingot")', 1200);
            await s.hold(1100);
            await s.look({x: 1080, y: 330}, {zoom: 1.45, ms: 1300});
            await s.hold(2200);
        },
    },
    {
        name: 'Rebuild', title: 'Plan a rebuild', page: '#/rebuild?show=A1', ready: '.rb3d[data-models]', sharp: 3,
        film: async (s) => {
            await s.hold(900);
            await s.look({x: 697, y: 330}, {zoom: 1.45, ms: 1100});
            await s.click('button:has-text("Add 1 Iron Rod constructor")', 1300);
            await s.hold(900);
            await s.look(null, {ms: 1000});
            await s.hold(1000);
            await s.look({x: 1100, y: 535}, {zoom: 2.6, ms: 1400});
            await s.hold(2600);
        },
    },
    {
        name: 'Timeline', title: 'See what happened', page: '#/timeline', ready: 'text=Machines over time',
        film: async (s) => {
            await s.hold(700);
            await s.look({x: 1060, y: 300}, {zoom: 1.6, ms: 1100});
            await s.hold(2000);
            await s.look({x: 650, y: 600}, {zoom: 1.6, ms: 1200});
            await s.hold(2400);
        },
    },
    {
        name: 'End', strip: false, page: '/site/index.html', ready: '#get h2',
        prepare: async (s) => {
            await only('get', `#get .copy{display:block;padding-top:120px}#get h2{font-size:72px}#get .sentence{font-size:26px;margin-top:22px}
                #get .scene{margin-top:auto}#get .how{display:block!important}`)(s);
            await s.app.locator('#get').evaluate((get) => {
                // The address stands out like the website's dark button.
                const link = get.querySelector('.sentence');
                link.textContent = 'satiscope.app';
                link.style.cssText = 'width:max-content;margin-top:32px;padding:16px 28px;background:var(--ink);color:var(--text);font-size:34px;font-weight:600;line-height:1.2';
                const foot = Object.assign(document.createElement('div'), {className: 'how'});
                foot.innerHTML = `<p>${document.querySelector('.foot span').textContent}</p>`;
                get.append(foot);
            });
            const train = () => s.app.locator('#tr').evaluate((t) => Number(/translate\(([-\d.]+)/.exec(t.getAttribute('transform'))[1]));
            for (let i = 0; i < 300 && !((await train()) > 0 && (await train()) < 120); i++) await s.skip(100);
        },
        film: async (s) => {
            await s.hold(4200);
        },
    },
];
