package com.cloudai.web;

import com.cloudai.common.BizException;
import com.cloudai.common.R;
import com.cloudai.service.PlatformEvaluationService;
import com.fasterxml.jackson.databind.JsonNode;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/** Service-only task API; browsers use the platform's authenticated BFF. */
@RestController
@RequestMapping("/api/internal/ontodataworks/v1/scopes/{scope}")
@RequiredArgsConstructor
public class PlatformEvaluationController {
    private final PlatformEvaluationService service;
    @Value("${cloudai.ontodataworks.token:}") private String token;
    private void auth(String supplied, String scope) {
        if (token.length()<32 || supplied==null || !scope.matches("[a-f0-9]{64}") ||
            !MessageDigest.isEqual(token.getBytes(StandardCharsets.UTF_8),supplied.getBytes(StandardCharsets.UTF_8)))
            throw BizException.forbidden();
    }
    @RequestMapping(value="/{*path}", method={RequestMethod.GET,RequestMethod.POST,RequestMethod.PUT,RequestMethod.DELETE})
    public R<JsonNode> dispatch(@PathVariable String scope, @PathVariable String path,
        @RequestHeader("X-OntoDataWorks-Token") String supplied,
        @RequestBody(required=false) JsonNode body, jakarta.servlet.http.HttpServletRequest request) {
        auth(supplied,scope);
        return R.ok(service.dispatch(scope, request.getMethod(),path,body));
    }
}
