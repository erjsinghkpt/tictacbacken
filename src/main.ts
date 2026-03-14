// src/main.ts

const rpcHelloWorld: nkruntime.RpcFunction = function (ctx: nkruntime.Context, logger: nkruntime.Logger, nk: nkruntime.Nakama, payload: string): string {
    logger.info("Hello World RPC was called by a client!");
    
    const response = { 
        message: "Fresh Server says Hello!",
        userId: ctx.userId 
    };
    
    return JSON.stringify(response);
}

// We MUST use 'function' here so Nakama sees it globally
function InitModule(ctx: nkruntime.Context, logger: nkruntime.Logger, nk: nkruntime.Nakama, initializer: nkruntime.Initializer) {
    logger.info("Fresh TypeScript Backend initialized!");
    initializer.registerRpc("hello_world", rpcHelloWorld);
}

// THE FIX: Reference the function so Rollup doesn't delete it
!InitModule && InitModule.bind(null);