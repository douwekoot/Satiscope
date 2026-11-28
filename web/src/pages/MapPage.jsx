// Map tab: the existing map canvas (public/map.js, served at /map) mounted full size inside the app. It is not
// rewritten: the canvas, its layers, sections and sheets stay as they are, only the frame around them is new.
// An alert link (#/map?show=<alert JSON>) is handed on as #show=, which the map already understands.
import { useMemo } from 'react';
import { Button, Flex } from 'antd';
import { ExpandOutlined } from '@ant-design/icons';

export default function MapPage() {
  const src = useMemo(() => {
    const q = window.location.hash.split('?')[1] || '';
    const show = new URLSearchParams(q).get('show');
    return show ? `/map#show=${encodeURIComponent(show)}` : '/map';
  }, []);
  return (
    <Flex vertical gap={8} style={{ flex: 1, minHeight: 0 }}>
      <iframe title="Factory map" src={src} className="mapframe" />
      <Flex justify="flex-end">
        <Button size="small" type="text" icon={<ExpandOutlined />} href="/map" target="_blank">Open the map on its own</Button>
      </Flex>
    </Flex>
  );
}
