// The small "Show on map" button on one row of a list: the target icon, named for what it shows.
import {Button, Tooltip} from 'antd';
import {AimOutlined} from '@ant-design/icons';

export function MapButton({name, onClick}) {
    return (
        <Tooltip title="Show on map">
            <Button size="small" type="text" icon={<AimOutlined/>} aria-label={`Show ${name} on map`} onClick={(e) => {
                e.stopPropagation();
                onClick();
            }}/>
        </Tooltip>
    );
}
