package com.enterprise.mdm.modeling.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.enterprise.mdm.modeling.entity.MdmModel;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface MdmModelMapper extends BaseMapper<MdmModel> {
}
