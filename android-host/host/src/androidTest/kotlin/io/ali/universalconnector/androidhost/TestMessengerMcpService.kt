package io.ali.universalconnector.androidhost

import android.app.Service
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import org.json.JSONArray
import org.json.JSONObject

/** Test-only exported Messenger MCP endpoint; never packaged in the production app. */
class TestMessengerMcpService : Service() {
    private val messenger by lazy {
        Messenger(Handler(Looper.getMainLooper()) { message ->
            handleRequest(message)
            true
        })
    }

    override fun onBind(intent: Intent?): IBinder = messenger.binder

    private fun handleRequest(message: Message) {
        val requestId = message.data.getString(AndroidMessengerMcpSessionHost.KEY_REQUEST_ID)
        try {
            val action = message.data.getString(AndroidMessengerMcpSessionHost.KEY_ACTION)
            val payloadText = message.data.getString(AndroidMessengerMcpSessionHost.KEY_PAYLOAD_JSON) ?: "{}"
            val payload = JSONObject(payloadText)
            val result = when (action) {
                AndroidMessengerMcpSessionHost.ACTION_OPEN ->
                    JSONObject().put("sessionId", "test-messenger-session-01")
                AndroidMessengerMcpSessionHost.ACTION_EXCHANGE -> {
                    exchangeCount += 1
                    val request = payload
                    val resultValue = when (request.optString("method")) {
                        "initialize" -> JSONObject()
                            .put("protocolVersion", "2025-11-25")
                            .put("capabilities", JSONObject().put("tools", JSONObject()))
                            .put("serverInfo", JSONObject()
                                .put("name", "Android Test MCP")
                                .put("version", "1.0.0"))
                        "tools/list" -> JSONObject().put(
                            "tools",
                            JSONArray().put(
                                JSONObject()
                                    .put("name", "ping")
                                    .put("description", "Test-only ping tool")
                                    .put("inputSchema", JSONObject()
                                        .put("type", "object")
                                        .put("properties", JSONObject())
                                        .put("additionalProperties", false))
                                    .put("annotations", JSONObject().put("readOnlyHint", true))
                            )
                        )
                        else -> JSONObject().put(
                            "content",
                            JSONArray().put(JSONObject().put("type", "text").put("text", "pong"))
                        )
                    }
                    JSONObject()
                        .put("jsonrpc", "2.0")
                        .put("id", request.get("id"))
                        .put("result", resultValue)
                }
                AndroidMessengerMcpSessionHost.ACTION_CLOSE ->
                    JSONObject().put("closed", true)
                else -> throw IllegalArgumentException("Unsupported test service action.")
            }
            sendResponse(message, requestId, true, result.toString(), null)
        } catch (failure: Throwable) {
            sendResponse(message, requestId, false, null, failure.message ?: "Test MCP service error.")
        }
    }

    private fun sendResponse(
        request: Message,
        requestId: String?,
        ok: Boolean,
        payloadJson: String?,
        error: String?
    ) {
        val response = Message.obtain(null, AndroidMessengerMcpSessionHost.RESPONSE_MESSAGE)
        response.data = Bundle().apply {
            putString(AndroidMessengerMcpSessionHost.KEY_REQUEST_ID, requestId)
            putBoolean(AndroidMessengerMcpSessionHost.KEY_OK, ok)
            if (payloadJson != null) {
                putString(AndroidMessengerMcpSessionHost.KEY_PAYLOAD_JSON, payloadJson)
            }
            if (error != null) putString(AndroidMessengerMcpSessionHost.KEY_ERROR, error)
        }
        request.replyTo?.send(response)
    }

    companion object {
        @Volatile
        var exchangeCount: Int = 0
    }
}
