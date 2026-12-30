// Overview's four pages (Overview, Flow, Timeline, Recap) share this switch, in the same place on each.
import PageTabs from './pagetabs.jsx';

export const OV_PAGES = ['overview', 'flow', 'timeline', 'recap'];
const HOST_ONLY = ['timeline', 'recap'];
const LABEL = {overview: 'Overview', flow: 'Flow', timeline: 'Timeline', recap: 'Recap'};

export default function OverviewTabs({page, limited, go}) {
    const pages = OV_PAGES.filter((k) => !(limited && HOST_ONLY.includes(k)));
    return (
        <div className="pgtools ovtabs">
            <PageTabs label="Overview pages" value={page} onChange={(k) => go(k)}
                      items={pages.map((k) => ({value: k, label: LABEL[k]}))}/>
        </div>
    );
}
