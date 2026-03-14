// src/main.ts

// Defines a custom Remote Procedure Call (RPC) endpoint that clients can trigger.
const helloWorld: nkruntime.RpcFunction = function (ctx: nkruntime.Context, logger: nkruntime.Logger, nk: nkruntime.Nakama, payload: string): string {
    // Prints a message to the server terminal to confirm the request was received.
    logger.info("Hello World RPC was called by a client!");
    
    // Creates a response object. 'ctx.userId' securely identifies the specific player making the request.
    const response = { 
        message: "Fresh Server says Hello!",
        userId: ctx.userId 
    };
    
    // Nakama requires RPCs to return a string, so we convert the JSON object into a text string.
    return JSON.stringify(response);
}

// This is the main entry point. Nakama searches for a global function named exactly 'InitModule' when it boots up.
// We MUST use 'function' here so Nakama sees it globally
function InitModule(ctx: nkruntime.Context, logger: nkruntime.Logger, nk: nkruntime.Nakama, initializer: nkruntime.Initializer) {
    // Logs a message to the terminal indicating the server successfully loaded this file.
    logger.info("Fresh TypeScript Backend initialized!");
    
    // Tells Nakama to map the network endpoint "hello_world" to our 'helloWorld' function above.
    initializer.registerRpc("hello_world", helloWorld);
}

// THE FIX: Reference the function so Rollup doesn't delete it
// Rollup (our build tool) deletes code that isn't called directly by us. Since Nakama calls this internally,
// this line tricks Rollup into keeping 'InitModule' safe in the final compiled file.
!InitModule && InitModule.bind(null);