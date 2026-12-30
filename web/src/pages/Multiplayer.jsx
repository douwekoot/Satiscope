// Multiplayer page: sharing, the players and the friends beside each other (.mpgrid in pages.css), all of the world
// picked in the menu. Every world has its own link, friends and settings.
import {FriendsCard, ShareCard, useSharing} from './SharingCard.jsx';
import {useCompanion} from '../companion.jsx';
import PlayersCard from './PlayersCard.jsx';

export default function Multiplayer({go}) {
    const {status} = useCompanion();
    const world = status?.world?.shown ?? null;
    return <World key={world} world={world} go={go}/>; // another world starts over, so nothing of the last one stays
}

function World({world, go}) {
    const s = useSharing(world);
    return (
        <div className="mpgrid">
            <ShareCard s={s}/>
            <PlayersCard go={go}/>
            {s.ready && !s.failed && s.info.world !== null ? <FriendsCard s={s}/> : null}
        </div>
    );
}
