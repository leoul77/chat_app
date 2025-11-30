document.addEventListener('DOMContentLoaded', () => {
    // --- DOM Elements ---
    const authContainer = document.getElementById('auth-container');
    const chatContainer = document.getElementById('chat-container');
    const loginForm = document.getElementById('login-form');
    const signupForm = document.getElementById('signup-form');
    const showSignup = document.getElementById('show-signup');
    const showLogin = document.getElementById('show-login');
    const loginButton = document.getElementById('login-button');
    const signupButton = document.getElementById('signup-button');
    const logoutButton = document.getElementById('logout-button');
    const messageInput = document.getElementById('message-input');
    const sendButton = document.getElementById('send-button');
    const fileInput = document.getElementById('file-input');
    const chatMessages = document.getElementById('chat-messages');
    const welcomeMessage = document.getElementById('welcome-message');
    const userList = document.getElementById('user-list');

    // --- State ---
    let ws;
    let username;
    let selectedUser = 'group';
    let currentUsers = [];
    let allMessages = [];

    // --- View Management ---
    const showChat = (loggedInUser) => {
        username = loggedInUser;
        authContainer.style.display = 'none';
        chatContainer.style.display = 'flex';
        welcomeMessage.textContent = `Welcome, ${username}!`;
    };

    const showAuth = () => {
        if (ws) ws.close();
        username = null;
        selectedUser = 'group';
        authContainer.style.display = 'block';
        chatContainer.style.display = 'none';
        // Clear state
        currentUsers = [];
        allMessages = [];
        userList.innerHTML = '';
        chatMessages.innerHTML = '';
        document.getElementById('login-username').value = '';
        document.getElementById('login-password').value = '';
        document.getElementById('signup-username').value = '';
        document.getElementById('signup-password').value = '';
    };

    // --- Event Listeners ---
    showSignup.addEventListener('click', (e) => { e.preventDefault(); loginForm.style.display = 'none'; signupForm.style.display = 'block'; });
    showLogin.addEventListener('click', (e) => { e.preventDefault(); signupForm.style.display = 'none'; loginForm.style.display = 'block'; });
    loginButton.addEventListener('click', attemptLogin);
    signupButton.addEventListener('click', attemptSignup);
    logoutButton.addEventListener('click', showAuth);
    sendButton.addEventListener('click', sendTextMessage);
    messageInput.addEventListener('keypress', (e) => { if (e.key === 'Enter') sendTextMessage(); });
    fileInput.addEventListener('change', handleFileUpload);

    // --- Authentication ---
    function attemptLogin() {
        const loginUsername = document.getElementById('login-username').value;
        const loginPassword = document.getElementById('login-password').value;
        if (!loginUsername || !loginPassword) return alert('All fields are required.');
        const action = () => ws.send(JSON.stringify({ type: 'login', payload: { username: loginUsername, password: loginPassword } }));
        if (!ws || ws.readyState === WebSocket.CLOSED) connectWebSocket(action);
        else action();
    }

    function attemptSignup() {
        const signupUsername = document.getElementById('signup-username').value;
        const signupPassword = document.getElementById('signup-password').value;
        if (!signupUsername || !signupPassword) return alert('All fields are required.');

        const doSignup = () => {
            ws.send(JSON.stringify({ type: 'signup', payload: { username: signupUsername, password: signupPassword } }));
        };

        if (ws && ws.readyState === WebSocket.OPEN) {
            doSignup();
        } else {
            connectWebSocket(doSignup);
        }
    }

    // --- Message & File Sending ---
    function sendTextMessage() {
        const messageText = messageInput.value;
        if (messageText && ws && ws.readyState === WebSocket.OPEN) {
            const messageType = selectedUser === 'group' ? 'message' : 'private_message';
            const payload = selectedUser === 'group' ? messageText : { to: selectedUser, text: messageText };
            ws.send(JSON.stringify({ type: messageType, payload }));
            messageInput.value = '';
        }
    }

    function handleFileUpload(e) {
        const file = e.target.files[0];
        if (!file) return;

        const formData = new FormData();
        formData.append('file', file);
        formData.append('from', username);
        formData.append('to', selectedUser);

        fetch('/upload', {
            method: 'POST',
            body: formData
        }).then(response => {
            if (!response.ok) {
                alert('File upload failed.');
            }
        }).catch(err => {
            console.error('File upload error:', err);
            alert('File upload error.');
        });
        
        // Clear the file input
        e.target.value = '';
    }

    // --- WebSocket Handling ---
    function connectWebSocket(callback) {
        ws = new WebSocket(`ws://${window.location.host}`);
        ws.onopen = () => { if (callback) callback(); };
        ws.onmessage = handleSocketMessage;
        ws.onclose = showAuth;
        ws.onerror = (err) => { console.error('WebSocket Error:', err); ws.close(); };
    }

    function handleSocketMessage(event) {
        const data = JSON.parse(event.data);
        const msg = data.payload;
        switch (data.type) {
            case 'login_success':
                showChat(msg.username);
                break;
            case 'login_error':
            case 'signup_error':
                alert(msg);
                break;
            case 'chat_history':
                allMessages = msg;
                renderMessages();
                break;
            case 'message':
            case 'private_message':
                allMessages.push(msg);
                if ((msg.to === 'group' && selectedUser === 'group') || 
                    (msg.from === selectedUser && msg.to === username) ||
                    (msg.to === selectedUser && msg.from === username)) {
                    addMessageToUI(msg);
                }
                break;
            case 'user_list':
                currentUsers = msg;
                updateUsersList();
                break;
        }
    }
    
    // --- UI Rendering ---
    function addMessageToUI(msg) {
        const messageElement = document.createElement('div');
        messageElement.classList.add('message', msg.from === username ? 'sent' : 'received');

        const usernameElement = document.createElement('div');
        usernameElement.classList.add('username');
        usernameElement.textContent = msg.from;

        const contentElement = document.createElement('div');
        contentElement.classList.add('message-content');

        switch(msg.type) {
            case 'image':
                const img = document.createElement('img');
                img.src = `/uploads/${msg.text}`;
                const imageLink = document.createElement('a');
                imageLink.href = `/uploads/${msg.text}`;
                imageLink.target = '_blank';
                imageLink.appendChild(img);
                contentElement.appendChild(imageLink);
                break;
            case 'file':
                const fileLink = document.createElement('a');
                fileLink.href = `/uploads/${msg.text}`;
                fileLink.textContent = msg.text;
                fileLink.target = '_blank';
                contentElement.appendChild(fileLink);
                break;
            default: // 'text'
                contentElement.textContent = msg.text;
                break;
        }
        
        if (msg.from !== username) {
            messageElement.appendChild(usernameElement);
        }
        messageElement.appendChild(contentElement);
        chatMessages.appendChild(messageElement);
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    function renderMessages() {
        chatMessages.innerHTML = '';
        allMessages
            .filter(msg => {
                if (selectedUser === 'group') return msg.to === 'group';
                return (msg.from === username && msg.to === selectedUser) || (msg.from === selectedUser && msg.to === username);
            })
            .forEach(addMessageToUI);
    }
    
    function updateUsersList() {
        const lastSelected = selectedUser;
        userList.innerHTML = '';
        
        const usersToShow = ['group', ...currentUsers.filter(u => u !== username)];

        usersToShow.forEach(user => {
            const li = document.createElement('li');
            li.textContent = user === 'group' ? 'Group Chat' : user;
            li.dataset.user = user;
            li.classList.toggle('active', user === lastSelected);
            li.addEventListener('click', () => {
                selectedUser = user;
                updateUsersList();
                renderMessages(); 
            });
            userList.appendChild(li);
        });
    }

    showAuth();
});