// src/main.ts

// =======================================================================
// PART 1: REMOTE PROCEDURE CALLS (RPCs)
// These are custom endpoints your Unity client can call on demand.
// =======================================================================

// A simple test endpoint to make sure the server is talking to the client.
const helloWorld: nkruntime.RpcFunction = function (ctx: nkruntime.Context, logger: nkruntime.Logger, nk: nkruntime.Nakama, payload: string): string {
    logger.info("Hello World RPC was called by a client!");
    
    // ctx.userId securely identifies the specific player making the request
    const response = { message: "Fresh Server says Hello!", userId: ctx.userId };
    return JSON.stringify(response);
}

// An endpoint Unity calls to find a waiting opponent, or host a new room.
const try_join_or_create: nkruntime.RpcFunction = function (ctx: nkruntime.Context, logger: nkruntime.Logger, nk: nkruntime.Nakama, payload: string): string {
    logger.info(`Player ${ctx.userId} is trying to join or create a game!`);

    // Step 1: Search the server for any 'TicTacToe' match that exactly 1 player is waiting in.
    const limit = 1;
    const isAuthoritative = true;
    const label = "TicTacToe"; 
    const minSize = 1; // At least 1 player is already in there
    const maxSize = 1; // No more than 1 player (so exactly 1 spot is open)

    const matches = nk.matchList(limit, isAuthoritative, label, minSize, maxSize);

    // Step 2: If we found a match with 1 human waiting, send that Match ID back so they can connect!
    if (matches.length > 0) {
        const foundMatchId = matches[0].matchId;
        logger.info(`Found open match! Sending user ${ctx.userId} to match ${foundMatchId}`);
        return JSON.stringify({ matchId: foundMatchId });
    }

    // Step 3: If no matches are open, create a brand new authoritative match for them to host.
    logger.info(`No open matches found. Creating a new match for user ${ctx.userId}`);
    // This looks up the "tictactoe" rulebook we registered at the bottom of this file.
    const newMatchId = nk.matchCreate("tictactoe", { isBotMatch: false });
    
    return JSON.stringify({ matchId: newMatchId });
}


// =======================================================================
// PART 2: THE MATCH HANDLERS (The "Rulebook")
// When nk.matchCreate("tictactoe") is called, Nakama uses these 7 
// specific functions to know how to run the physics/logic of the room.
// =======================================================================

// 1. matchInit (The Setup)
// Triggered: Only ONCE, the exact moment the server creates the match.
const matchInit: nkruntime.MatchInitFunction = (ctx, logger, nk, params) => {
    logger.info("A new TicTacToe room was initialized!");
    
    // 'state' is the memory of the game. Nakama will hold onto this 
    // object and pass it to every other function below so they can read/edit it.
    const state = {
        board: Array(9).fill(0), // Creates an empty 3x3 grid [0,0,0,0,0,0,0,0,0]
        marks: {},               // Keeps track of which player is 'X' and who is 'O'
        nextTurn: "X"            // 'X' always goes first
    };
    
    // 1. Return the state
    // 2. tickRate: 1 means matchLoop runs 1 time per second. (Use 10+ for fast action games).
    // 3. label: A tag so the matchList search in the RPC above can find this room.
    return { state, tickRate: 1, label: "TicTacToe" };
};

// 2. matchJoinAttempt (The Bouncer)
// Triggered: Every time a Unity client calls `Socket.JoinMatchAsync()`.
const matchJoinAttempt: nkruntime.MatchJoinAttemptFunction = (ctx, logger, nk, dispatcher, tick, state, presence, metadata) => {
    logger.info(`Player ${presence.userId} is attempting to join the room...`);
    
    // Look at our 'state' object to see how many people are already in the room.
    const playerCount = Object.keys(state.marks).length;
    
    // We only want 2 players. If playerCount is less than 2, accept is TRUE.
    return { state, accept: playerCount < 2 }; 
};

// 3. matchJoin (The Welcome Wagon)
// Triggered: Immediately AFTER matchJoinAttempt says "accept: true".
const matchJoin: nkruntime.MatchJoinFunction = (ctx, logger, nk, dispatcher, tick, state, presences) => {
    // 'presences' is an array of everyone who just joined.
    presences.forEach(p => {
        // If this player isn't in our marks dictionary yet, assign them a seat.
        if (!state.marks[p.userId]) {
            // Give the very first person in the room 'X'. Give the second person 'O'.
            state.marks[p.userId] = Object.keys(state.marks).length === 0 ? "X" : "O";
            logger.info(`Assigned ${state.marks[p.userId]} to player ${p.userId}`);
        }
    });

    // Return the updated state so the rest of the game knows about the new player.
    return { state };
};

// 4. matchLoop (The Referee / The Heartbeat)
const matchLoop: nkruntime.MatchLoopFunction = (ctx, logger, nk, dispatcher, tick, state, messages) => {
    
    // Loop through any messages sent by Unity during this tick
    for (const message of messages) {
        
        // OpCode 1 means "A player is trying to make a move"
        if (message.opCode === 1) {
            
            // 1. Decode the JSON data sent from Unity
            // Nakama receives data as bytes, so we convert it to a string first
            const dataString = nk.binaryToString(message.data);
            const moveData = JSON.parse(dataString); // We expect Unity to send: { "position": 4 }
            
            const playerMark = state.marks[message.sender.userId]; // 'X' or 'O'

            // 2. Is it this player's turn? AND is that board spot empty?
            if (playerMark === state.nextTurn && state.board[moveData.position] === 0) {
                
                // 3. Update the board
                state.board[moveData.position] = playerMark;
                
                // 4. Swap turns (If X just went, it's O's turn)
                state.nextTurn = (state.nextTurn === "X") ? "O" : "X";
                
                logger.info(`Player ${playerMark} took position ${moveData.position}. It is now ${state.nextTurn}'s turn.`);

                // 5. Broadcast the updated state to ALL players so their screens update!
                dispatcher.broadcastMessage(1, JSON.stringify(state));
            } else {
                logger.info(`Player ${playerMark} tried to make an illegal move!`);
            }
        }
    }

    return { state };
};

// 5. matchLeave (The Goodbye)
// Triggered: When a player closes the app, loses internet, or leaves the match.
// Note: We added explicit types (any, number, etc.) here so TypeScript doesn't complain!
const matchLeave: nkruntime.MatchLeaveFunction = (ctx: nkruntime.Context, logger: nkruntime.Logger, nk: nkruntime.Nakama, dispatcher: nkruntime.MatchDispatcher, tick: number, state: any, presences: nkruntime.Presence[]) => {
    presences.forEach(player => {
        logger.info(`Player ${player.userId} left the game.`);
    });
    return { state };
};

// 6. matchTerminate (The Cleanup)
// Triggered: When the match is forcibly shut down by the server.
const matchTerminate: nkruntime.MatchTerminateFunction = (ctx: nkruntime.Context, logger: nkruntime.Logger, nk: nkruntime.Nakama, dispatcher: nkruntime.MatchDispatcher, tick: number, state: any, graceSeconds: number) => {
    return { state };
};

// 7. matchSignal (The Outside Communicator)
// Triggered: When an outside source tries to send a signal into a running match.
// Nakama STRICTLY REQUIRES this function to exist, even if we don't use it!
const matchSignal: nkruntime.MatchSignalFunction = (ctx: nkruntime.Context, logger: nkruntime.Logger, nk: nkruntime.Nakama, dispatcher: nkruntime.MatchDispatcher, tick: number, state: any, data: string) => {
    return { state, data };
};


// =======================================================================
// PART 3: MODULE REGISTRATION
// This is the main entry point. Nakama searches for 'InitModule' on boot.
// =======================================================================
function InitModule(ctx: nkruntime.Context, logger: nkruntime.Logger, nk: nkruntime.Nakama, initializer: nkruntime.Initializer) {
    logger.info("Fresh TypeScript Backend initialized!");
    
    // Register our custom RPC endpoints
    initializer.registerRpc("hello_world", helloWorld);
    initializer.registerRpc("try_join_or_create", try_join_or_create);

    // Register our "Game Cartridge"
    // THE FIX: We map every function explicitly using "key: value" syntax 
    // because Nakama's engine strictly requires *ast.PropertyKeyed parsing here!
    initializer.registerMatch("tictactoe", {
        matchInit: matchInit, 
        matchJoinAttempt: matchJoinAttempt, 
        matchJoin: matchJoin, 
        matchLeave: matchLeave, 
        matchLoop: matchLoop, 
        matchTerminate: matchTerminate,
        matchSignal: matchSignal // Required to prevent server crash
    });
}

// Trick Rollup (our build tool) into keeping 'InitModule' safe in the final compiled file.
!InitModule && InitModule.bind(null);