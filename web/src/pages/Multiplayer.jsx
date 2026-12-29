// Multiplayer page: sharing with friends, the players of the followed world on a map, the friends and the share settings.
// From 1100 px it is one window high (.mpgrid in pages.css).
import {FriendsCard, ShareCard, ShareSettings, useSharing} from './SharingCard.jsx';
import PlayersCard from './PlayersCard.jsx';

export default function Multiplayer({go}) {
    const s = useSharing();
    return (
        <div className="mpgrid">
            <ShareCard s={s}/>
            <PlayersCard go={go}/>
            {s.ready && !s.failed ? (
                <div className="mpside">
                    <FriendsCard s={s}/>
                    <ShareSettings s={s}/>
                </div>
            ) : null}
        </div>
    );
}
