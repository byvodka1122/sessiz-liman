// Geliştirme ve test için yerel PeerJS bağlantı sunucusu: node scripts/peer-server.mjs
import { PeerServer } from 'peer';

const port = Number(process.env.PEER_PORT ?? 9000);
PeerServer({ port, host: '127.0.0.1', path: '/sl' }, () => console.log(`peer server: http://localhost:${port}/sl`));
