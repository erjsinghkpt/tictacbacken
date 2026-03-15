// src/main.ts

// =======================================================================
// PART 1: REMOTE PROCEDURE CALLS (RPCs)
// =======================================================================

const helloWorld: nkruntime.RpcFunction = function (ctx, logger, nk, payload): string {
    logger.info("Hello World RPC was called!");
    const response = { message: "Fresh Server says Hello!", userId: ctx.userId };
    return JSON.stringify(response);
}

/**
 * Logic:
 * 1. Look for a 'TicTacToe' match with exactly 1 human waiting.
 * 2. If found, return that ID so the second human joins.
 * 3. If none found, create a NEW match and tell it to spawn a Bot.
 */
const try_join_or_create: nkruntime.RpcFunction = function (ctx, logger, nk, payload): string {
    const limit = 1;
    const isAuthoritative = true;
    const label = "TicTacToe"; 
    const minSize = 1; 
    const maxSize = 1; 

    const matches = nk.matchList(limit, isAuthoritative, label, minSize, maxSize);

    if (matches.length > 0) {
        return JSON.stringify({ matchId: matches[0].matchId });
    }

    // No human found? Create a match with the 'isBotMatch' flag set to true
    const newMatchId = nk.matchCreate("tictactoe", { isBotMatch: true });
    return JSON.stringify({ matchId: newMatchId });
}

// =======================================================================
// PART 2: THE MATCH HANDLERS (The "Rulebook")
// =======================================================================

const matchInit: nkruntime.MatchInitFunction = (ctx, logger, nk, params) => {
    logger.info("Match Initialized. Bot Mode: %s", params?.isBotMatch);
    
    const state = {
        board: Array(9).fill(0), // [0,0,0,0,0,0,0,0,0]
        marks: {} as {[key: string]: string}, // Mapping: userId -> "X" or "O"
        nextTurn: "X",
        isBotMatch: params?.isBotMatch || false,
        botUserId: "ai-bot-player" 
    };
    
    return { state, tickRate: 1, label: "TicTacToe" };
};

const matchJoinAttempt: nkruntime.MatchJoinAttemptFunction = (ctx, logger, nk, dispatcher, tick, state, presence, metadata) => {
    const playerCount = Object.keys(state.marks).length;
    // Max 2 players allowed (One human, plus either one bot or one other human)
    return { state, accept: playerCount < 2 }; 
};

const matchJoin: nkruntime.MatchJoinFunction = (ctx, logger, nk, dispatcher, tick, state, presences) => {
    presences.forEach(p => {
        if (!state.marks[p.userId]) {
            // First person gets X, second gets O
            state.marks[p.userId] = Object.keys(state.marks).length === 0 ? "X" : "O";
            logger.info("User %s joined as %s", p.userId, state.marks[p.userId]);
        }
    });

    // If this is a bot match and only the first human has joined, fill the second slot with the bot
    if (state.isBotMatch && Object.keys(state.marks).length === 1) {
        state.marks[state.botUserId] = "O";
        logger.info("Bot assigned to player O");
    }

    return { state };
};

const matchLoop: nkruntime.MatchLoopFunction = (ctx, logger, nk, dispatcher, tick, state, messages) => {
    
    // 1. Process Human Messages
    for (const message of messages) {
        if (message.opCode === 1) { // OpCode 1 = "Make Move"
            const moveData = JSON.parse(nk.binaryToString(message.data));
            const playerMark = state.marks[message.sender.userId];

            // Validate Move: Is it their turn? Is the spot empty?
            if (playerMark === state.nextTurn && state.board[moveData.position] === 0) {
                state.board[moveData.position] = playerMark;
                state.nextTurn = (state.nextTurn === "X") ? "O" : "X";
                
                // Broadcast updated board to everyone
                dispatcher.broadcastMessage(1, JSON.stringify(state));
            }
        }
    }

    // 2. Process Bot Logic (AI Turn)
    // If it is 'O's turn and O is the Bot
    if (state.nextTurn === "O" && state.marks[state.botUserId] === "O") {
        const emptyIndices = [];
        for (let i = 0; i < state.board.length; i++) {
            if (state.board[i] === 0) emptyIndices.push(i);
        }

        if (emptyIndices.length > 0) {
            // Pick a random available spot
            const botChoice = emptyIndices[Math.floor(Math.random() * emptyIndices.length)];
            
            state.board[botChoice] = "O";
            state.nextTurn = "X";
            
            logger.info("Bot moved to position %d", botChoice);

            // Broadcast the bot's move to the human player
            dispatcher.broadcastMessage(1, JSON.stringify(state));
        }
    }

    return { state };
};

const matchLeave: nkruntime.MatchLeaveFunction = (ctx, logger, nk, dispatcher, tick, state, presences) => {
    presences.forEach(p => logger.info("Player %s left", p.userId));
    return { state };
};

const matchTerminate: nkruntime.MatchTerminateFunction = (ctx, logger, nk, dispatcher, tick, state, graceSeconds) => {
    return { state };
};

const matchSignal: nkruntime.MatchSignalFunction = (ctx, logger, nk, dispatcher, tick, state, data) => {
    return { state, data };
};

// =======================================================================
// PART 3: MODULE REGISTRATION
// =======================================================================

function InitModule(ctx: nkruntime.Context, logger: nkruntime.Logger, nk: nkruntime.Nakama, initializer: nkruntime.Initializer) {
    // RPCs
    initializer.registerRpc("hello_world", helloWorld);
    initializer.registerRpc("try_join_or_create", try_join_or_create);

    // Match Handlers
    // Note: Explicit key-value mapping used for Goja compatibility
    initializer.registerMatch("tictactoe", {
        matchInit: matchInit, 
        matchJoinAttempt: matchJoinAttempt, 
        matchJoin: matchJoin, 
        matchLeave: matchLeave, 
        matchLoop: matchLoop, 
        matchTerminate: matchTerminate,
        matchSignal: matchSignal 
    });

    logger.info("Tic-Tac-Toe Module Loaded Successfully!");
}

// Keep InitModule for Rollup
!InitModule && InitModule.bind(null);