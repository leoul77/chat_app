const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const fs = require('fs');
const multer = require('multer');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// --- FILE STORAGE SETUP ---
const UPLOADS_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR);
}

const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, UPLOADS_DIR);
    },
    filename: function (req, file, cb) {
        // Use original name + timestamp to avoid conflicts
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, file.originalname);
    }
});

const upload = multer({ storage: storage });

// --- STATIC FOLDERS ---
app.use(express.static(path.join(__dirname)));
app.use('/uploads', express.static(UPLOADS_DIR));
app.use(express.json());


// --- DATABASE SETUP ---
const USERS_FILE = path.join(__dirname, 'users.json');
const MESSAGES_FILE = path.join(__dirname, 'messages.json');

let users = {};
let messages = [];

try {
    users = JSON.parse(fs.readFileSync(USERS_FILE));
} catch (e) { console.log('Could not read users.json'); }

try {
    messages = JSON.parse(fs.readFileSync(MESSAGES_FILE));
} catch(e) { console.log('Could not read messages.json'); }

const onlineUsers = {};

const saveUsers = () => fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
const saveMessages = () => fs.writeFileSync(MESSAGES_FILE, JSON.stringify(messages, null, 2));


// --- WEBSOCKET LOGIC ---
wss.on('connection', ws => {
    ws.on('message', message => {
        try {
            const data = JSON.parse(message);
            const { type, payload } = data;

            switch (type) {
                case 'login':
                    if (users[payload.username] && users[payload.username] === payload.password) {
                        ws.username = payload.username;
                        onlineUsers[payload.username] = ws;
                        
                        ws.send(JSON.stringify({ type: 'login_success', payload: { username: payload.username } }));
                        
                        const userHistory = messages.filter(msg => msg.to === 'group' || msg.from === ws.username || msg.to === ws.username);
                        ws.send(JSON.stringify({ type: 'chat_history', payload: userHistory }));
                        
                        broadcastOnlineUsers();
                    } else {
                        ws.send(JSON.stringify({ type: 'login_error', payload: 'Invalid credentials' }));
                    }
                    break;
                // ... (signup remains the same)
                case 'signup':
                    if (users[payload.username]) {
                        ws.send(JSON.stringify({ type: 'signup_error', payload: 'Username already exists' }));
                    } else {
                        users[payload.username] = payload.password;
                        saveUsers();

                        ws.username = payload.username;
                        onlineUsers[payload.username] = ws;
                        ws.send(JSON.stringify({ type: 'login_success', payload: { username: payload.username } }));
                        ws.send(JSON.stringify({ type: 'chat_history', payload: [] }));
                        broadcastOnlineUsers();
                    }
                    break;
                case 'message': {
                    const newMessage = { from: ws.username, to: 'group', text: payload, type: 'text', timestamp: new Date() };
                    messages.push(newMessage);
                    saveMessages();
                    broadcast({ type: 'message', payload: newMessage });
                    break;
                }
                case 'private_message': {
                    const newMessage = { from: ws.username, to: payload.to, text: payload.text, type: 'text', timestamp: new Date() };
                    messages.push(newMessage);
                    saveMessages();

                    const targetSocket = onlineUsers[payload.to];
                    if (targetSocket && targetSocket.readyState === WebSocket.OPEN) {
                        targetSocket.send(JSON.stringify({ type: 'private_message', payload: newMessage }));
                    }

                    // Send to sender (current user)
                    if (ws.readyState === WebSocket.OPEN) {
                        ws.send(JSON.stringify({ type: 'private_message', payload: newMessage }));
                    }
                    break;
                }
            }
        } catch (e) {
            console.error('Failed to parse message:', message, e);
        }
    });

    ws.on('close', () => {
        if (ws.username) {
            delete onlineUsers[ws.username];
            broadcastOnlineUsers();
        }
    });
});

// --- UPLOAD ENDPOINT ---
app.post('/upload', upload.single('file'), (req, res) => {
    if (!req.file) {
        return res.status(400).send('No file uploaded.');
    }

    const { from, to } = req.body;
    if (!from || !to) {
        return res.status(400).send('Missing from/to information.');
    }

    const newMessage = {
        from: from,
        to: to,
        text: req.file.filename,
        type: req.file.mimetype.startsWith('image/') ? 'image' : 'file',
        timestamp: new Date()
    };
    messages.push(newMessage);
    saveMessages();

    if (to === 'group') {
        broadcast({ type: 'message', payload: newMessage });
    } else {
        const targetSocket = onlineUsers[to];
        if (targetSocket && targetSocket.readyState === WebSocket.OPEN) {
            targetSocket.send(JSON.stringify({ type: 'private_message', payload: newMessage }));
        }
        // Also send to self
        const senderSocket = onlineUsers[from];
        if (senderSocket && senderSocket.readyState === WebSocket.OPEN) {
             senderSocket.send(JSON.stringify({ type: 'private_message', payload: newMessage }));
        }
    }

    res.status(200).send('File uploaded successfully.');
});


function broadcast(data) {
    Object.values(onlineUsers).forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify(data));
        }
    });
}

function broadcastOnlineUsers() {
    const userList = Object.keys(onlineUsers);
    broadcast({ type: 'user_list', payload: userList });
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server is listening on port ${PORT}`);
});
