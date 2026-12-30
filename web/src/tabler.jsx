// Tabler Icons (outline) for new icons; the Ant Design icons already in the app stay. The svg files come from
// @tabler/icons (a devDependency: the bundle contains them). Canvas code uses the raw path data (tablerPaths),
// React code the <Tabler> component.
import coins from '@tabler/icons/outline/coins.svg?raw';
import notes from '@tabler/icons/outline/notes.svg?raw';
import gamepad from '@tabler/icons/outline/device-gamepad-2.svg?raw';
import server from '@tabler/icons/outline/server.svg?raw';
import users from '@tabler/icons/outline/users.svg?raw';
import floppy from '@tabler/icons/outline/device-floppy.svg?raw';
import selector from '@tabler/icons/outline/selector.svg?raw';
import worldIcon from '@tabler/icons/outline/world.svg?raw';
import hourglass from '@tabler/icons/outline/hourglass.svg?raw';
import refresh from '@tabler/icons/outline/refresh.svg?raw';
import alarmSnooze from '@tabler/icons/outline/alarm-snooze.svg?raw';
import download from '@tabler/icons/outline/download.svg?raw';
import upload from '@tabler/icons/outline/upload.svg?raw';
import hammer from '@tabler/icons/outline/hammer.svg?raw';
import diamond from '@tabler/icons/outline/diamond.svg?raw';
import alertTriangle from '@tabler/icons/outline/alert-triangle.svg?raw';
import home from '@tabler/icons/outline/home.svg?raw';
import mapPin from '@tabler/icons/outline/map-pin.svg?raw';
import listCheck from '@tabler/icons/outline/list-check.svg?raw';
import clipboardPlus from '@tabler/icons/outline/clipboard-plus.svg?raw';
import droplet from '@tabler/icons/outline/droplet.svg?raw';
import arrowBarDown from '@tabler/icons/outline/arrow-bar-down.svg?raw';
import playerPlay from '@tabler/icons/outline/player-play.svg?raw';
import shape from '@tabler/icons/outline/shape.svg?raw';
import textSize from '@tabler/icons/outline/text-size.svg?raw';
import map2 from '@tabler/icons/outline/map-2.svg?raw';
import brandGithub from '@tabler/icons/outline/brand-github.svg?raw';
import stack2 from '@tabler/icons/outline/stack-2.svg?raw';
import pencil from '@tabler/icons/outline/pencil.svg?raw';
import checks from '@tabler/icons/outline/checks.svg?raw';
import doorExit from '@tabler/icons/outline/door-exit.svg?raw';
import minus from '@tabler/icons/outline/minus.svg?raw';
import square from '@tabler/icons/outline/square.svg?raw';
import squares from '@tabler/icons/outline/squares.svg?raw';
import chevronLeft from '@tabler/icons/outline/chevron-left.svg?raw';
import x from '@tabler/icons/outline/x.svg?raw';

import puzzle from '@tabler/icons/outline/puzzle.svg?raw';
import verified from '@tabler/icons/outline/rosette-discount-check.svg?raw';
import buildingFactory2 from '@tabler/icons/outline/building-factory-2.svg?raw';
import bolt from '@tabler/icons/outline/bolt.svg?raw';
import settings from '@tabler/icons/outline/settings.svg?raw';
import pick from '@tabler/icons/outline/pick.svg?raw';
import icArrowBarToRight from '@tabler/icons/outline/arrow-bar-to-right.svg?raw';
import icGauge from '@tabler/icons/outline/gauge.svg?raw';
import icBattery2 from '@tabler/icons/outline/battery-2.svg?raw';
import icChartLine from '@tabler/icons/outline/chart-line.svg?raw';
import icEngine from '@tabler/icons/outline/engine.svg?raw';
import icPlugOff from '@tabler/icons/outline/plug-off.svg?raw';
import icPlayerPause from '@tabler/icons/outline/player-pause.svg?raw';
import icPlayerStop from '@tabler/icons/outline/player-stop.svg?raw';
import icPackageOff from '@tabler/icons/outline/package-off.svg?raw';
import icPackages from '@tabler/icons/outline/packages.svg?raw';
import icTrain from '@tabler/icons/outline/train.svg?raw';
import icTruck from '@tabler/icons/outline/truck.svg?raw';
import worldShare from '@tabler/icons/outline/world-share.svg?raw';
import linkOff from '@tabler/icons/outline/link-off.svg?raw';
import deviceDesktop from '@tabler/icons/outline/device-desktop.svg?raw';
import cloud from '@tabler/icons/outline/cloud.svg?raw';
import icTicket from '@tabler/icons/outline/ticket.svg?raw';
import icTrophy from '@tabler/icons/outline/trophy.svg?raw';
import icArrowBarUp from '@tabler/icons/outline/arrow-bar-up.svg?raw';

export const hasTabler = (name) => Object.prototype.hasOwnProperty.call(RAW, name);
const RAW = {
    'world-share': worldShare,
    'device-desktop': deviceDesktop,
    cloud,
    'link-off': linkOff,
    'arrow-bar-to-right': icArrowBarToRight,
    'gauge': icGauge,
    'battery-2': icBattery2,
    'chart-line': icChartLine,
    'engine': icEngine,
    'plug-off': icPlugOff,
    'player-pause': icPlayerPause,
    'player-stop': icPlayerStop,
    'package-off': icPackageOff,
    'packages': icPackages,
    'train': icTrain,
    'truck': icTruck,
    'ticket': icTicket,
    'trophy': icTrophy,
    'arrow-bar-up': icArrowBarUp,
    puzzle,
    'rosette-discount-check': verified,
    'building-factory-2': buildingFactory2,
    bolt,
    settings,
    pick,
    notes: notes,
    hammer,
    diamond,
    'alert-triangle': alertTriangle,
    home,
    'map-pin': mapPin,
    'list-check': listCheck,
    'clipboard-plus': clipboardPlus,
    'map-2': map2,
    shape,
    'text-size': textSize,
    'player-play': playerPlay,
    droplet,
    coins,
    'arrow-bar-down': arrowBarDown,
    'door-exit': doorExit,
    'brand-github': brandGithub,
    minus,
    square,
    squares,
    x,
    'chevron-left': chevronLeft,
    'stack-2': stack2,
    pencil,
    checks,
    'device-gamepad-2': gamepad,
    server,
    users,
    'device-floppy': floppy,
    selector,
    world: worldIcon,
    hourglass,
    refresh,
    'alarm-snooze': alarmSnooze,
    download,
    upload
};
const cache = {};

/** Path data (24 x 24 box, stroke 2) of an icon, without the empty bounding path. */
export function tablerPaths(name) {
    return cache[name] ??= [...(RAW[name] ?? '').matchAll(/<path\s+d="([^"]+)"/g)].map((m) => m[1]);
}

export function Tabler({name, size = 14, stroke = 2, style, ...p}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke}
             strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
             style={{flex: 'none', display: 'inline-block', verticalAlign: '-0.15em', ...style}} {...p}>
            {tablerPaths(name).map((d, i) => <path key={i} d={d}/>)}
        </svg>
    );
}
