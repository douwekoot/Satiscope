// The one look for switching between pages and views: Ant Design tabs with an orange underline. Segmented stays for filters.
import {Tabs} from 'antd';

export default function PageTabs({label, value, onChange, items}) {
    return <Tabs className="pagetabs" aria-label={label} activeKey={value} onChange={onChange}
                 items={items.map((i) => ({key: i.value, label: i.label}))}/>;
}
