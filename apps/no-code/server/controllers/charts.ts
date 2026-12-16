import { Response } from 'express';
import qs from 'qs'
import { RequestWithUser } from '@qelos/api-kit/dist/types';
import { BlueprintPropertyType, CRUDOperation, PermissionScope } from '@qelos/global-types';
import { IBlueprint } from '../models/blueprint';
import { getScopeToCurrentUser } from '@qelos/api-kit';
import { getUserPermittedScopes } from '../services/entities-permissions.service';
import { getEntityModel } from '../services/entity-storage.service';
import { getEntityQuery } from '../services/entities.service';
import { getChartFilter } from '../services/entity-filters.service';
import mongoose from 'mongoose'


/**
 * Creates a robust sum aggregation expression that handles various data types
 * @param propToSum - The property name to sum
 * @returns MongoDB aggregation expression for sum with type checking
 */
function createSumExpression(propToSum: string) {
  return {
    $sum: {
      $switch: {
        branches: [
          { case: { $isNumber: `$metadata.${propToSum}` }, then: `$metadata.${propToSum}` },
          { case: { $eq: [`$metadata.${propToSum}`, null] }, then: 0 },
          { case: { $not: { $isNumber: { $toDouble: `$metadata.${propToSum}` } } }, then: 0 }
        ],
        default: { $toDouble: `$metadata.${propToSum}` }
      }
    }
  };
}

interface RequestWithBlueprint extends RequestWithUser {
  _parsedUrl: {
    query: string;
  } & any;
  blueprint: IBlueprint;
  query: {
    scopeToCurrentUser?: boolean;
  } & RequestWithUser['query'];
  permittedScopes: PermissionScope[] | true;
}

export function checkChartPermissions(req: RequestWithBlueprint, res: Response, next: Function) {
  const blueprint: IBlueprint = req.blueprint;
  const permittedScopes = getUserPermittedScopes(req.user, blueprint, CRUDOperation.READ, getScopeToCurrentUser(req));

  if (!(permittedScopes === true || permittedScopes.length > 0)) {
    res.status(403).json({ message: 'not permitted' }).end();
    return;
  }
  req.permittedScopes = permittedScopes;
  next();
}

export async function getStandardChart(req, res: Response) {
  const blueprint: IBlueprint = req.blueprint;
  const chartType = req.params.chartType;

  const propToAggregate: string = req.query.x?.toString() || '';
  const propType = blueprint.properties[propToAggregate]?.type;

  if (!propToAggregate || !propType) {
    res.status(400).json({ message: 'xAxis is required' }).end();
    return;
  }

  // the caller's filters first: the scope of what they may read is applied on top of them
  const query = {
    ...getChartFilter(qs.parse(req._parsedUrl.query, { depth: 3 }), blueprint, ['x']),
    ...getEntityQuery({ blueprint, req, permittedScopes: req.permittedScopes })
  }
  
  // Convert string IDs to ObjectId for aggregation queries
  if (query.workspace && typeof query.workspace === 'string' && mongoose.Types.ObjectId.isValid(query.workspace)) {
    query.workspace = new mongoose.Types.ObjectId(query.workspace);
  }
  if (query.user && typeof query.user === 'string' && mongoose.Types.ObjectId.isValid(query.user)) {
    query.user = new mongoose.Types.ObjectId(query.user);
  }

  let $group;
  switch (propType) {
    case BlueprintPropertyType.DATE:
    case BlueprintPropertyType.DATETIME:
      $group = {
        _id: { $dayOfWeek: `$metadata.${propToAggregate}` },
        count: { $sum: 1 }
      }
      break;
    case BlueprintPropertyType.TIME:
      $group = {
        _id: { $hour: `$metadata.${propToAggregate}` },
        count: { $sum: 1 }
      }
      break;
    case BlueprintPropertyType.STRING:
    case BlueprintPropertyType.NUMBER:
    case BlueprintPropertyType.BOOLEAN:
      $group = {
        _id: `$metadata.${propToAggregate}`,
        count: { $sum: 1 }
      }
      break;
    case BlueprintPropertyType.OBJECT:
      res.status(400).json({ message: 'cannot aggregate objects' }).end();
      return;
  }

  const data = await getEntityModel(blueprint).aggregate([
    { $match: query },
    {
      $group,
    },
    { $sort: { _id: 1 } }
  ]).exec()

  // return this kind of object: https://echarts.apache.org/examples/en/editor.html?c=line-simple
  res.json({
    tooltip: {
      trigger: 'axis',
      axisPointer: {
        type: 'shadow',
        label: {
          show: true
        }
      }
    },
    toolbox: {
      show: true,
      feature: {
        saveAsImage: { show: true }
      }
    },
    xAxis: {
      type: 'category',
      data: data.map(d => d._id)
    },
    yAxis: {
      type: 'value'
    },
    series: [
      {
        data: data.map(d => d.count),
        type: chartType,
        showBackground: true,
      }
    ]
  }).end();
}

export async function getPieChart(req, res: Response) {
  const blueprint: IBlueprint = req.blueprint;
  const propToAggregate: string = req.query.x?.toString() || '';
  const propType = blueprint.properties[propToAggregate]?.type;
  const propDisplayName = blueprint.properties[propToAggregate]?.title;

  if (!propToAggregate || !propType) {
    res.status(400).json({ message: 'xAxis is required' }).end();
    return;
  }

  let $group;
  switch (propType) {
    case BlueprintPropertyType.DATE:
    case BlueprintPropertyType.DATETIME:
      $group = {
        _id: { $dayOfWeek: `$metadata.${propToAggregate}` },
        count: { $sum: 1 }
      }
      break;
    case BlueprintPropertyType.TIME:
      $group = {
        _id: { $hour: `$metadata.${propToAggregate}` },
        count: { $sum: 1 }
      }
      break;
    case BlueprintPropertyType.STRING:
    case BlueprintPropertyType.NUMBER:
    case BlueprintPropertyType.BOOLEAN:
      $group = {
        _id: `$metadata.${propToAggregate}`,
        count: { $sum: 1 }
      }
      break;
    case BlueprintPropertyType.OBJECT:
      res.status(400).json({ message: 'cannot aggregate objects' }).end();
      return;
  }

  // the caller's filters first: the scope of what they may read is applied on top of them
  const query = {
    ...getChartFilter(qs.parse(req._parsedUrl.query, { depth: 3 }), blueprint, ['x']),
    ...getEntityQuery({ blueprint, req, permittedScopes: req.permittedScopes })
  }
  
  // Convert string IDs to ObjectId for aggregation queries
  if (query.workspace && typeof query.workspace === 'string' && mongoose.Types.ObjectId.isValid(query.workspace)) {
    query.workspace = new mongoose.Types.ObjectId(query.workspace);
  }
  if (query.user && typeof query.user === 'string' && mongoose.Types.ObjectId.isValid(query.user)) {
    query.user = new mongoose.Types.ObjectId(query.user);
  }

  const data = await getEntityModel(blueprint).aggregate([
    { $match: query },
    { $group },
    { $sort: { _id: 1 } }
  ]).exec();

  // return this kind of object: https://echarts.apache.org/examples/en/editor.html?c=pie-simple
  res.json({
    tooltip: {
      trigger: 'item'
    },
    legend: {
      orient: 'vertical',
      left: 'inline-start',
      data: data.map(d => (d._id ?? 'Unknown').toString())
    },
    series: [
      {
        name: propDisplayName,
        type: 'pie',
        radius: '50%',
        avoidLabelOverlap: false,
        data: data.map(d => ({ value: d.count, name: (d._id ?? 'Unknown').toString() })),
        emphasis: {
          itemStyle: {
            shadowBlur: 10,
            shadowOffsetX: 0,
            shadowColor: 'rgba(0, 0, 0, 0.2)'
          }
        }
      }
    ]
  }).end();
}

export async function getCountCard(req, res: Response) {
  const blueprint: IBlueprint = req.blueprint;

  const query = {
    ...getChartFilter(qs.parse(req._parsedUrl.query, { depth: 3 }), blueprint),
    ...getEntityQuery({ blueprint, req, permittedScopes: req.permittedScopes })
  }

  const data = await getEntityModel(blueprint).countDocuments(query).exec();
  res.json({ count: data }).end();
}

export async function getSumCard(req, res: Response) {
  const blueprint: IBlueprint = req.blueprint;
  
  const propToSum: string = req.query.sum?.toString() || '';
  const propToGroupBy: string = req.query.groupBy?.toString() || '';
  
  const sumPropType = blueprint.properties[propToSum]?.type;
  
  if (!propToSum || !sumPropType) {
    res.status(400).json({ message: 'sum property is required' }).end();
    return;
  }
  
  if (sumPropType !== BlueprintPropertyType.NUMBER) {
    res.status(400).json({ message: 'sum property must be of type number' }).end();
    return;
  }
  
  const query = {
    ...getChartFilter(qs.parse(req._parsedUrl.query, { depth: 3 }), blueprint, ['sum', 'groupBy']),
    ...getEntityQuery({ blueprint, req, permittedScopes: req.permittedScopes })
  }
  
  // Convert string IDs to ObjectId for aggregation queries
  if (query.workspace && typeof query.workspace === 'string' && mongoose.Types.ObjectId.isValid(query.workspace)) {
    query.workspace = new mongoose.Types.ObjectId(query.workspace);
  }
  if (query.user && typeof query.user === 'string' && mongoose.Types.ObjectId.isValid(query.user)) {
    query.user = new mongoose.Types.ObjectId(query.user);
  }
  
  if (!propToGroupBy) {
    const result = await getEntityModel(blueprint).aggregate([
      { $match: query },
      { 
        $group: { 
          _id: null, 
          sum: createSumExpression(propToSum)
        } 
      }
    ]).exec();
    
    // Handle case where no documents match the query
    if (!result || result.length === 0) {
      res.json({ sum: 0 }).end();
      return;
    }
    
    res.json({ sum: result[0].sum }).end();
    return;
  }
  
  const groupPropType = blueprint.properties[propToGroupBy]?.type;
  if (!groupPropType) {
    res.status(400).json({ message: 'groupBy property not found' }).end();
    return;
  }
  
  if (groupPropType === BlueprintPropertyType.OBJECT) {
    res.status(400).json({ message: 'cannot group by objects' }).end();
    return;
  }
  
  let $group;
  switch (groupPropType) {
    case BlueprintPropertyType.DATE:
    case BlueprintPropertyType.DATETIME:
      $group = {
        _id: { $dayOfWeek: `$metadata.${propToGroupBy}` },
        sum: createSumExpression(propToSum)
      }
      break;
    case BlueprintPropertyType.TIME:
      $group = {
        _id: { $hour: `$metadata.${propToGroupBy}` },
        sum: createSumExpression(propToSum)
      }
      break;
    case BlueprintPropertyType.STRING:
    case BlueprintPropertyType.NUMBER:
    case BlueprintPropertyType.BOOLEAN:
      $group = {
        _id: `$metadata.${propToGroupBy}`,
        sum: createSumExpression(propToSum)
      }
      break;
    default:
      res.status(400).json({ message: 'cannot group by objects' }).end();
      return;
  }
  
  const data = await getEntityModel(blueprint).aggregate([
    { $match: query },
    { $group },
    { $sort: { _id: 1 } }
  ]).exec();
  
  res.json({
    groups: data.map(d => ({
      group: d._id,
      sum: d.sum
    })),
    sum: data.reduce((acc, d) => acc + d.sum, 0)
  }).end();
}