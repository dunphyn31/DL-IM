const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

app.use(express.static('public'));
app.use('/heroes', express.static(path.join(__dirname, 'heroes')));

// State
let sessionState = {
    markers: [], 
    drawings: [] 
};

// API
app.get('/api/heroes', (req, res) => {
    const namesPath = path.join(__dirname, 'heroes', 'hero_names.txt');
    fs.readFile(namesPath, 'utf8', (err, data) => {
        if (err) return res.json([]);
        let matches = data.match(/"([^"]+)"/g);
        if (matches) {
            return res.json(matches.map(n => n.replace(/"/g, '')));
        } else {
            return res.json(data.split(/[\r\n,]+/).map(s => s.trim()).filter(s => s.length > 0));
        }
    });
});

io.on('connection', (socket) => {
    socket.emit('init_state', sessionState);

    socket.on('update_markers', (markers) => {
        sessionState.markers = markers;
        socket.broadcast.emit('update_markers', markers);
    });

    socket.on('new_drawing', (data) => {
        sessionState.drawings.push(data);
        socket.broadcast.emit('new_drawing', data);
    });

    socket.on('delete_drawing', (id) => {
        sessionState.drawings = sessionState.drawings.filter(d => d.id !== id);
        io.emit('delete_drawing', id);
    });

    socket.on('clear_board', () => {
        sessionState = { markers: [], drawings: [] };
        io.emit('clear_board');
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));