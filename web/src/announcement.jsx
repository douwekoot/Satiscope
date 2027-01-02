// An announcement from satiscope.app, shown until you close it (src/announcements.js).
import {useEffect, useRef, useState} from 'react';
import {Button, Flex, Modal, Typography} from 'antd';

const AGAIN = 10 * 60000;
const post = (body) => fetch('/api/announcements', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});

export default function Announcement() {
    const [news, setNews] = useState(null);
    const [open, setOpen] = useState(false);
    const closed = useRef(new Set()); // an answer already on its way must not reopen one you closed
    useEffect(() => {
        const read = () => fetch('/api/announcements').then((r) => (r.ok ? r.json() : null)).then((d) => {
            if (!d || closed.current.has(d.news?.id)) return;
            setNews((n) => d.news ?? n);
            setOpen(!!d.news);
        }).catch(() => {});
        read();
        // The companion may still be fetching its list when the page opens.
        const soon = setTimeout(read, 20000);
        const id = setInterval(read, AGAIN);
        return () => {
            clearTimeout(soon);
            clearInterval(id);
        };
    }, []);
    if (!news) return null;
    const {title, text, image, link} = news;
    const close = () => {
        closed.current.add(news.id);
        setOpen(false);
        post({close: news.id}).catch(() => {});
    };
    return (
        <Modal open={open} onCancel={close} centered width={image ? 820 : 402} footer={null} aria-label={title}
               className={image ? 'news news-pic' : 'news'}
               styles={{container: {padding: 0}, mask: {background: 'rgba(0, 0, 0, 0.82)'}}}>
            <Flex className="newssplit">
                {image ? <div className="newsside"><img src={image} alt=""/></div> : null}
                <Flex vertical justify="flex-end" className="newsbody">
                    <h2>{title}</h2>
                    <Typography.Paragraph type="secondary" className="newstext">{text}</Typography.Paragraph>
                    <Flex justify="flex-end" gap={8}>
                        <Button type="text" onClick={close}>Close</Button>
                        {link ? <Button type="primary" href={link.url} target="_blank" rel="noopener noreferrer" onClick={close}>{link.label}</Button> : null}
                    </Flex>
                </Flex>
            </Flex>
        </Modal>
    );
}
