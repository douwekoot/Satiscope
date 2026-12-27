// Multiplayer page: the players of the followed world, and everything about sharing it with friends.
import SharingCard from './SharingCard.jsx';
import PlayersCard from './PlayersCard.jsx';

export default function Multiplayer({go}) {
    return (
        <div className="stack">
            <PlayersCard go={go}/>
            <SharingCard/>
        </div>
    );
}
