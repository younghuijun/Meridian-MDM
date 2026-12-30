package com.enterprise.mdm.system.security;

import com.enterprise.mdm.common.security.MdmSecurityContext;
import com.enterprise.mdm.common.security.MdmSecurityContextHolder;
import com.enterprise.mdm.system.service.SystemService;
import io.jsonwebtoken.Claims;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

/**
 * 解析 JWT Token 或演示角色切换头 (X-Mdm-Role-Id)，构建当前请求的 MdmSecurityContext
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class MdmJwtRoleFilter extends OncePerRequestFilter {

    public static final String HEADER_ROLE_ID = "X-Mdm-Role-Id";
    public static final String HEADER_USERNAME = "X-Mdm-Username";

    private final JwtUtil jwtUtil;
    private final SystemService systemService;

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        try {
            String username = request.getHeader(HEADER_USERNAME);
            String roleIdOverride = request.getHeader(HEADER_ROLE_ID);

            String authHeader = request.getHeader("Authorization");
            if (authHeader != null && authHeader.startsWith("Bearer ")) {
                String token = authHeader.substring(7).trim();
                if (!token.isEmpty()) {
                    try {
                        Claims claims = jwtUtil.parseToken(token);
                        if (claims.getSubject() != null && !claims.getSubject().isBlank()) {
                            username = claims.getSubject();
                        }
                    } catch (Exception e) {
                        log.debug("JWT parse skipped: {}", e.getMessage());
                    }
                }
            }

            if ((username != null && !username.isBlank()) || (roleIdOverride != null && !roleIdOverride.isBlank())) {
                MdmSecurityContext ctx = systemService.resolveSecurityContext(username, roleIdOverride);
                MdmSecurityContextHolder.set(ctx);
            } else {
                MdmSecurityContextHolder.set(MdmSecurityContext.defaultSuperAdmin());
            }
            filterChain.doFilter(request, response);
        } finally {
            MdmSecurityContextHolder.clear();
        }
    }
}
