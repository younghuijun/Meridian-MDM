package com.enterprise.mdm.common.util;

import com.fasterxml.jackson.core.JsonGenerator;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.JsonSerializer;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializerProvider;

import java.io.IOException;

/**
 * 将数据库 JSONB 字符串字段直接序列化为标准 JSON 对象/数组，避免前端二次 JSON.parse
 */
public class JsonbRawSerializer extends JsonSerializer<String> {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    @Override
    public void serialize(String value, JsonGenerator gen, SerializerProvider serializers) throws IOException {
        if (value == null || value.isBlank()) {
            gen.writeNull();
            return;
        }
        try {
            JsonNode node = MAPPER.readTree(value);
            gen.writeTree(node);
        } catch (Exception e) {
            gen.writeString(value);
        }
    }
}
