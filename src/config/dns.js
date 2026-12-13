import dns from 'node:dns';
// Some local ISPs refuse the SRV lookup that mongodb+srv needs.
dns.setServers(['8.8.8.8', '1.1.1.1']);