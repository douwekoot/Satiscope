// Overview's four pages (Overview, Flow, Timeline, Recap) share this switch, in the same place on each.
import {Segmented} from 'antd';

export const OV_PAGES = ['overview', 'flow', 'timeline', 'recap'];
const HOST_ONLY = ['timeline', 'recap'];
const LABEL = {overview: 'Overview', flow: 'Flow', timeline: 'Timeline', recap: 'Recap'};

export default function OverviewTabs({page, limited, go}) {
    const pages = OV_PAGES.filter((k) => !(limited && HOST_ONLY.includes(k)));
    return (
        <div className="pgtools ovtabs">
            <Segmented aria-label="Overview pages" value={page} onChange={(k) => go(k)}
                       options={pages.map((k) => ({value: k, label: LABEL[k]}))}/>
        </div>
    );
}
