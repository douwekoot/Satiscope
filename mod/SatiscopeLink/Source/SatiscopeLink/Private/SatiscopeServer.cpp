#include "SatiscopeServer.h"

#include "HttpPath.h"
#include "HttpServerModule.h"
#include "HttpServerRequest.h"
#include "HttpServerResponse.h"
#include "IHttpRouter.h"
#include "Misc/ConfigCacheIni.h"

DEFINE_LOG_CATEGORY_STATIC(LogSatiscope, Log, All);

namespace
{
    constexpr uint32 Port = 8093;

    // The game's DefaultEngine.ini binds every listener to all interfaces. Override our port only, in memory.
    void ForceLoopback()
    {
        const TCHAR* Section = TEXT("HTTPServer.Listeners");
        const TCHAR* Key = TEXT("ListenerOverrides");
        const FString Override = FString::Printf(TEXT("(Port=%u,BindAddress=localhost)"), Port);

        TArray<FString> Overrides;
        GConfig->GetArray(Section, Key, Overrides, GEngineIni);
        if (!Overrides.Contains(Override))
        {
            Overrides.Add(Override);
            GConfig->SetArray(Section, Key, Overrides, GEngineIni);
        }
    }

    // A web page that points its own host name at 127.0.0.1 (DNS rebinding) sends that name as Host.
    bool IsLocalHost(const FHttpServerRequest& Request)
    {
        const TArray<FString>* Host = Request.Headers.Find(TEXT("Host"));
        return Host && Host->Num() == 1
            && ((*Host)[0] == FString::Printf(TEXT("127.0.0.1:%u"), Port)
                || (*Host)[0] == FString::Printf(TEXT("localhost:%u"), Port));
    }
}

void USatiscopeServer::OnWorldBeginPlay(UWorld& World)
{
    Super::OnWorldBeginPlay(World);
    if (!World.IsGameWorld() || World.GetNetMode() == NM_Client)
    {
        return;
    }

    ForceLoopback();
    FHttpServerModule& Server = FHttpServerModule::Get();
    Router = Server.GetHttpRouter(Port, true);
    if (!Router)
    {
        UE_LOG(LogSatiscope, Warning, TEXT("Port %u is not available."), Port);
        return;
    }
    InfoRoute = Router->BindRoute(FHttpPath(TEXT("/getSatiscopeInfo")), EHttpServerRequestVerbs::VERB_GET,
        FHttpRequestHandler::CreateUObject(this, &USatiscopeServer::HandleInfo));
    Server.StartAllListeners();
}

void USatiscopeServer::Deinitialize()
{
    // Unbind only: StopAllListeners would also stop the game's own listeners.
    if (Router && InfoRoute)
    {
        Router->UnbindRoute(InfoRoute);
    }
    Router.Reset();
    Super::Deinitialize();
}

bool USatiscopeServer::HandleInfo(const FHttpServerRequest& Request, const FHttpResultCallback& OnComplete)
{
    TUniquePtr<FHttpServerResponse> Response =
        FHttpServerResponse::Create(FString(TEXT("{\"mod\":\"0.1.0\",\"schema\":1}")), TEXT("application/json"));
    if (!IsLocalHost(Request))
    {
        Response = FHttpServerResponse::Create(FString(), TEXT("text/plain"));
        Response->Code = EHttpServerResponseCodes::Denied;
    }
    OnComplete(MoveTemp(Response));
    return true;
}
