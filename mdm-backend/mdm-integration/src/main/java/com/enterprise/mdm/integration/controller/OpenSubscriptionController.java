package com.enterprise.mdm.integration.controller;

import com.enterprise.mdm.common.api.ApiResponse;
import com.enterprise.mdm.integration.service.SubscriptionService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@Tag(name = "3b. 主数据开放订阅消费网关 (Open Subscription API)")
@RestController
@RequestMapping("/api/v1/open/subscriptions")
@RequiredArgsConstructor
public class OpenSubscriptionController {

    private final SubscriptionService subscriptionService;

    @Operation(summary = "下游系统拉取主数据订阅服务（强制校验 X-API-Key 并写入调用审计日志）")
    @GetMapping("/{viewCode}")
    public ApiResponse<Map<String, Object>> pullSubscription(
            @PathVariable String viewCode,
            @RequestHeader(value = "X-API-Key", required = false) String apiKey,
            @RequestHeader(value = "X-Mdm-Api-Key", required = false) String legacyApiKey,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int pageSize,
            HttpServletRequest request) {
        String effectiveKey = (apiKey != null && !apiKey.isBlank()) ? apiKey : legacyApiKey;
        String clientIp = request != null ? request.getRemoteAddr() : "127.0.0.1";
        return ApiResponse.ok(subscriptionService.consumeOpenSubscription(
                viewCode, effectiveKey, page, pageSize, clientIp, "OPEN_API"
        ));
    }
}
