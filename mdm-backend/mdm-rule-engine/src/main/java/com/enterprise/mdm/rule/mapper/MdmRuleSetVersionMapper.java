package com.enterprise.mdm.rule.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.enterprise.mdm.rule.entity.MdmRuleSetVersion;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface MdmRuleSetVersionMapper extends BaseMapper<MdmRuleSetVersion> {

    @Update("""
            INSERT INTO mdm_rule_set_version (model_key, entity_key, version_no, updated_at)
            VALUES (#{modelKey}, #{entityKey}, 1, CURRENT_TIMESTAMP)
            ON CONFLICT (model_key, entity_key)
            DO UPDATE SET version_no = mdm_rule_set_version.version_no + 1, updated_at = CURRENT_TIMESTAMP
            """)
    void bumpVersion(@Param("modelKey") String modelKey, @Param("entityKey") String entityKey);
}
