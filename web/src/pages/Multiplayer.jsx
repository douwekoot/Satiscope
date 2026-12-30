// Multiplayer page: sharing, the players and the friends beside each other (.mpgrid in pages.css).
import {FriendsCard, ShareCard, useSharing} from './SharingCard.jsx';
import PlayersCard from './PlayersCard.jsx';

export default function Multiplayer({go}) {
    const s = useSharing();
    return (
        <div className="mpgrid">
            <ShareCard s={s}/>
            <PlayersCard go={go}/>
            {s.ready && !s.failed ? <FriendsCard s={s}/> : null}
        </div>
    );
}
