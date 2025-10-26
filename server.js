// --- Imports ---
const http = require('http');
const express = require('express');
const WebSocket = require('ws');

// --- Express Setup (so Replit/Render gives us an HTTPS endpoint) ---
const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// --- Port setup ---
const PORT = process.env.PORT || 8080;

// --- Data Structures ---
const rooms = new Map(); // roomId -> Set of user connections
const users = new Map(); // ws connection -> { userId, userName, roomId }

console.log(`WebSocket server running on port ${PORT}`);

// --- WebSocket Handling ---
wss.on('connection', (ws) => {
    console.log('New client connected');

    ws.on('message', (data) => {
        try {
            const message = JSON.parse(data);
            handleMessage(ws, message);
        } catch (error) {
            console.error('Error parsing message:', error);
        }
    });

    ws.on('close', () => handleDisconnect(ws));
    ws.on('error', (error) => console.error('WebSocket error:', error));
});

// --- Express Route (optional test) ---
app.get('/', (req, res) => {
    res.send('✅ WebSocket Signaling Server is running.');
});

// --- Message Handlers ---
function handleMessage(ws, message) {
    switch (message.type) {
        case 'get-rooms':
            sendRoomList(ws);
            break;
        case 'join-room':
            joinRoom(ws, message);
            break;
        case 'leave-room':
            leaveRoom(ws);
            break;
        case 'video-frame':
            broadcastToRoom(ws, message, 'video-frame');
            break;
        case 'audio-chunk':
            broadcastToRoom(ws, message, 'audio-chunk');
            break;
        case 'text-message':
            broadcastToRoom(ws, message, 'text-message');
            break;
        default:
            console.log('Unknown message type:', message.type);
    }
}

function sendRoomList(ws) {
    const roomList = [];
    rooms.forEach((users, roomId) => {
        roomList.push({ roomId, userCount: users.size });
    });
    send(ws, { type: 'room-list', data: roomList });
}

function joinRoom(ws, message) {
    const { roomId, userId, userName } = message;

    if (!rooms.has(roomId)) {
        rooms.set(roomId, new Set());
        console.log(`Room created: ${roomId}`);
    }

    const room = rooms.get(roomId);
    if (room.size >= 5) {
        send(ws, { type: 'error', data: 'Room is full' });
        return;
    }

    room.add(ws);
    users.set(ws, { userId, userName, roomId });

    console.log(`User ${userName} joined room ${roomId}`);

    send(ws, { type: 'joined-room', roomId });

    broadcastToRoomExcept(ws, roomId, {
        type: 'user-joined',
        userId,
        data: { userId, userName },
    });

    // Send existing users to new user
    room.forEach((client) => {
        if (client !== ws && client.readyState === WebSocket.OPEN) {
            const existingUser = users.get(client);
            if (existingUser) {
                send(ws, {
                    type: 'user-joined',
                    userId: existingUser.userId,
                    data: existingUser,
                });
            }
        }
    });
}

function leaveRoom(ws) {
    const user = users.get(ws);
    if (!user) return;
    const { userId, roomId } = user;
    const room = rooms.get(roomId);
    if (room) {
        room.delete(ws);
        broadcastToRoom(ws, { type: 'user-left', roomId, userId }, 'user-left');
        if (room.size === 0) {
            rooms.delete(roomId);
            console.log(`Room deleted: ${roomId}`);
        }
    }
    users.delete(ws);
    console.log(`User ${userId} left room ${roomId}`);
}

function handleDisconnect(ws) {
    leaveRoom(ws);
    console.log('Client disconnected');
}

function broadcastToRoom(ws, message, type) {
    const user = users.get(ws);
    if (!user) return;
    const { roomId, userId } = user;
    const room = rooms.get(roomId);
    if (!room) return;
    const broadcastMessage = {
        type,
        roomId,
        userId,
        data: message.data,
    };
    room.forEach((client) => {
        if (client !== ws && client.readyState === WebSocket.OPEN) {
            send(client, broadcastMessage);
        }
    });
}

function broadcastToRoomExcept(ws, roomId, message) {
    const room = rooms.get(roomId);
    if (!room) return;
    room.forEach((client) => {
        if (client !== ws && client.readyState === WebSocket.OPEN) {
            send(client, message);
        }
    });
}

function send(ws, message) {
    if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(message));
    }
}

// --- Graceful Shutdown ---
process.on('SIGINT', () => {
    console.log('\nClosing server...');
    wss.close(() => {
        console.log('Server closed');
        process.exit(0);
    });
});

// --- Start Server ---
server.listen(PORT, () => console.log(`✅ Server running on port ${PORT}`));
